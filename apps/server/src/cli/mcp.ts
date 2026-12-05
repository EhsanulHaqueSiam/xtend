// @effect-diagnostics nodeBuiltinImport:off -- the MCP transport is newline-delimited JSON on raw stdio streams.
import * as NodeReadline from "node:readline";
import type * as NodeStream from "node:stream";

import {
  Compose_METHODS,
  Library_METHODS,
  Plan_METHODS,
  Scores_METHODS,
  Search_METHODS,
  WS_METHODS,
} from "@xtend/contracts";
import * as Schema from "effect/Schema";

import packageJson from "../../package.json" with { type: "json" };
import { RATE_CARD } from "../x/XClient.ts";
import * as Methods from "./methods.ts";

/**
 * A hand-rolled MCP server: initialize, tools/list and tools/call over stdio.
 * Each tool is one rpc on the running service, so an agent gets the same
 * behaviour, costs and budget as a click in the app. `methods` and `call`
 * reach every rpc; the rest are shortcuts for the common ones.
 */
const text = { type: "string" } as const;

// No tool edits a post: X's Edit post goes only through the session, which never acts for an agent.
export const MCP_TOOLS = [
  {
    name: "methods",
    description:
      "Every Xtend service method with what it costs. Give `method` for its payload as JSON Schema, or `prefix` (compose., plan., analyze., scores., library., engage., leads., automate.) to narrow the list.",
    inputSchema: { type: "object", properties: { prefix: text, method: text } },
  },
  {
    name: "call",
    description:
      "Run one Xtend service method, exactly as the app's click would. Paid methods are refused until `confirm` is true: tell the user the price first. Likes, replies, DMs and posts go through the paid X API; the x.com session acts only for the user's own click in the app.",
    inputSchema: {
      type: "object",
      properties: {
        method: text,
        payload: { type: "object" },
        confirm: { type: "boolean" },
      },
      required: ["method"],
    },
  },
  {
    name: "draft_post",
    description: "Save a post as a draft in Compose. Returns the draft.",
    inputSchema: { type: "object", properties: { text }, required: ["text"] },
  },
  {
    name: "queue_post",
    description: `Save a post and queue it for the next posting slot. Posting costs $${RATE_CARD.post.toFixed(3)} ($${RATE_CARD.postWithLink.toFixed(2)} with a link).`,
    inputSchema: { type: "object", properties: { text }, required: ["text"] },
  },
  {
    name: "report_handle",
    description: "Account score report for an X handle from the stored samples.",
    inputSchema: { type: "object", properties: { handle: text }, required: ["handle"] },
  },
  {
    name: "search_library",
    description: `Search X posts (advanced search syntax works). A paid read ($${RATE_CARD.searchPage} a page) unless cached.`,
    inputSchema: {
      type: "object",
      properties: { query: text, mode: { type: "string", enum: ["top", "latest"] } },
      required: ["query"],
    },
  },
  {
    name: "spend_summary",
    description: "This month's and today's spend against the budget.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_saved_searches",
    description: "List the current account's saved searches in Xtend.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "save_search",
    description: "Save a query locally for the current account. Free.",
    inputSchema: { type: "object", properties: { query: text }, required: ["query"] },
  },
  {
    name: "unsave_search",
    description: "Remove a saved query from the current account. Free.",
    inputSchema: { type: "object", properties: { query: text }, required: ["query"] },
  },
] as const;

export type Call = (method: string, payload: unknown) => Promise<unknown>;

const Id = Schema.Union([Schema.Number, Schema.String, Schema.Null]);
const Request = Schema.Struct({
  id: Schema.optional(Id),
  method: Schema.String,
  params: Schema.optional(Schema.Unknown),
});
const decodeRequest = Schema.decodeUnknownResult(Request);
const decodeId = Schema.decodeUnknownResult(Schema.Struct({ id: Id }));

const errorReply = (id: typeof Id.Type, code: number, message: string) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});
const ToolCall = Schema.Struct({
  name: Schema.String,
  arguments: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});
const decodeToolCall = Schema.decodeUnknownResult(ToolCall);

const Payload = Schema.Record(Schema.String, Schema.Unknown);
const CallArgs = Schema.Struct({
  method: Schema.String,
  payload: Schema.optional(Payload),
  confirm: Schema.optional(Schema.Boolean),
});
const decodeCallArgs = Schema.decodeUnknownSync(CallArgs);
const MethodsArgs = Schema.Struct({
  prefix: Schema.optional(Schema.String),
  method: Schema.optional(Schema.String),
});
const decodeMethodsArgs = Schema.decodeUnknownSync(MethodsArgs);

const runTool = async (
  name: string,
  args: Record<string, unknown>,
  call: Call,
): Promise<unknown> => {
  switch (name) {
    case "methods": {
      const { prefix, method } = decodeMethodsArgs(args);
      if (method === undefined) return Methods.listMethods(prefix);
      if (!Methods.isMethod(method)) throw new Error(`unknown method ${method}`);
      return Methods.describeMethod(method);
    }
    case "call": {
      const { method, payload = {}, confirm = false } = decodeCallArgs(args);
      const refused = Methods.refusal(method, payload, confirm);
      if (refused !== null) throw new Error(refused);
      return call(method, payload);
    }
    case "draft_post":
      return call(Compose_METHODS.draftCreate, { blocks: [{ text: args["text"] }] });
    case "queue_post":
      return call(Compose_METHODS.draftCreate, { blocks: [{ text: args["text"] }] }).then((draft) =>
        call(Plan_METHODS.queue, { id: (draft as { id: string }).id }),
      );
    case "report_handle":
      // People type handles as they read them on X; the contract stores them without the @.
      return call(Scores_METHODS.report, {
        handle:
          typeof args["handle"] === "string" ? args["handle"].replace(/^@/, "") : args["handle"],
      });
    case "search_library":
      return call(Library_METHODS.search, { query: args["query"], mode: args["mode"] ?? "top" });
    case "spend_summary":
      return call(WS_METHODS.spendSummary, {});
    case "list_saved_searches":
      return call(Search_METHODS.list, {});
    case "save_search":
      return call(Search_METHODS.save, { query: args["query"] });
    case "unsave_search":
      return call(Search_METHODS.unsave, { query: args["query"] });
    default:
      return Promise.reject(new Error(`unknown tool ${name}`));
  }
};

/** Answers one JSON-RPC message; null for notifications. */
export async function handleMcpMessage(message: unknown, call: Call): Promise<unknown> {
  const decoded = decodeRequest(message);
  // Answered rather than dropped: a client waiting on this id would hang.
  if (decoded._tag === "Failure") {
    const id = decodeId(message);
    return errorReply(id._tag === "Success" ? id.success.id : null, -32600, "invalid request");
  }
  const { id, method, params } = decoded.success;
  if (id === undefined) return null;
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, detail: string) => errorReply(id, code, detail);
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "xtend", version: packageJson.version },
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: MCP_TOOLS });
    case "tools/call": {
      const tool = decodeToolCall(params);
      if (tool._tag === "Failure") return fail(-32602, "name and arguments required");
      try {
        const result = await runTool(tool.success.name, tool.success.arguments ?? {}, call);
        return reply({ content: [{ type: "text", text: JSON.stringify(result, null, 2) }] });
      } catch (error) {
        return reply({ content: [{ type: "text", text: String(error) }], isError: true });
      }
    }
    default:
      return fail(-32601, `method not found: ${method}`);
  }
}

/** Serves MCP over a line-delimited stdio pair until the input ends. */
export function runMcpStdio(
  input: NodeStream.Readable,
  output: NodeStream.Writable,
  call: Call,
): Promise<void> {
  const lines = NodeReadline.createInterface({ input, crlfDelay: Infinity });
  let chain = Promise.resolve();
  lines.on("line", (line) => {
    if (line.trim() === "") return;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      message = undefined;
    }
    // Answers go out in request order; a slow search must not reorder a ping after it.
    chain = chain.then(async () => {
      const response =
        message === undefined
          ? errorReply(null, -32700, "parse error")
          : await handleMcpMessage(message, call);
      if (response !== null) output.write(JSON.stringify(response) + "\n");
    });
  });
  return new Promise((resolve) => lines.once("close", () => void chain.then(resolve)));
}
