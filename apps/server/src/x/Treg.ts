import { XApiError } from "@xtend/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Hash from "effect/Hash";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { HttpClient, HttpClientRequest } from "effect/http";
import type { HttpClientError } from "effect/http";

import * as Budget from "../budget/Budget.ts";
import * as Metrics from "../observability/Metrics.ts";
import * as SettingsStore from "../settings/SettingsStore.ts";

// Overridable only so the scenarios (scripts/scenarios) can point the service at its fake treg.
const TREG_BASE = process.env.XTEND_TREG_URL ?? "https://treg.to";
/**
 * A call treg has not answered by then is given up on, so a hung socket cannot hold a
 * reservation forever. It may still have been served, so like a silent answer it costs its quote.
 */
const CALL_TIMEOUT = Duration.minutes(2);
/** Refusals before any provider served the call (bad token, no balance, rate limited) are never billed. */
const UNBILLED_STATUSES: ReadonlySet<number> = new Set([401, 402, 429]);

const TregCliConfig = Schema.fromJsonString(Schema.Struct({ token: Schema.String }));
const decodeCliConfig = Schema.decodeUnknownEffect(TregCliConfig);
const JsonText = Schema.fromJsonString(Schema.Unknown);
const encodeJson = Schema.encodeSync(JsonText);
const decodeJson = Schema.decodeUnknownEffect(JsonText);
const isXApiError = Schema.is(XApiError);

export interface TregCall {
  /** Catalog id (`anyapi.x.search.posts`) or the team's own tool path (`x/2/tweets`). */
  readonly endpoint: string;
  readonly method?: "GET" | "POST" | "DELETE";
  readonly query?: Record<string, string | number | boolean | undefined>;
  readonly body?: unknown;
  /** Screen or automation paying for the call; ends up in the spend meter. */
  readonly purpose: string;
  /** Serve from x_cache when a copy younger than this exists. Reads only. */
  readonly cacheFor?: Duration.Duration;
  /** A free read: a cache miss answers an empty body instead of calling X. */
  readonly cacheOnly?: boolean;
  /** Price treg quoted in the catalog; checked against the budget before the call. */
  readonly expectedCostUsd?: number;
}

export interface TregResponse {
  readonly status: number;
  readonly body: unknown;
  readonly costUsd: number;
  readonly cached: boolean;
}

/**
 * The one door to treg. Every external call goes through `call`, which finds
 * the token, checks the monthly budget, caches reads, and logs what it cost.
 * Nothing else in the service may hold a credential or talk to a provider.
 */
export class Treg extends Context.Service<
  Treg,
  {
    readonly call: (input: TregCall) => Effect.Effect<TregResponse, XApiError>;
    /** True when `call` with this input would be served from x_cache right now. */
    readonly isCached: (input: TregCall) => Effect.Effect<boolean>;
  }
>()("xtend/x/Treg") {}

/** What treg says it charged, or the quoted price when it says nothing; a silent call must not read as free. */
export const costOf = (
  headers: Record<string, string>,
  body: unknown,
  expected: number,
): { readonly costUsd: number; readonly source: "header" | "body" | "quote" } => {
  const header = headers["x-treg-cost-usd"] ?? headers["x-treg-cost"];
  if (header !== undefined && Number.isFinite(Number(header)))
    return { costUsd: Number(header), source: "header" };
  if (typeof body === "object" && body !== null) {
    const cost =
      (body as { costUsd?: unknown; cost_usd?: unknown }).costUsd ??
      (body as { cost_usd?: unknown }).cost_usd;
    if (typeof cost === "number") return { costUsd: cost, source: "body" };
  }
  return { costUsd: expected, source: "quote" };
};

/**
 * Whether the call never left: the host did not resolve or refused the connection. Node names the
 * failing syscall only then, on each address's error when it tried several.
 */
const neverSent = ({ reason }: HttpClientError.HttpClientError) => {
  if (reason._tag !== "TransportError") return true;
  const { cause } = reason;
  const first: unknown = cause instanceof AggregateError ? cause.errors[0] : cause;
  const syscall = first instanceof Error && "syscall" in first ? first.syscall : undefined;
  return syscall === "connect" || syscall === "getaddrinfo";
};

const make = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient;
  const sql = yield* SqlClient.SqlClient;
  const settings = yield* SettingsStore.SettingsStore;
  const budget = yield* Budget.Budget;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const cliToken = Effect.gen(function* () {
    const home = process.env.HOME ?? process.env.USERPROFILE ?? ".";
    const text = yield* fs.readFileString(path.join(home, ".treg", "config.json"));
    return (yield* decodeCliConfig(text)).token;
  }).pipe(Effect.orElseSucceed(() => null));

  const token = Effect.gen(function* () {
    const stored = yield* settings.tregToken.pipe(Effect.orElseSucceed(() => null));
    return stored ?? process.env.XTEND_TREG_TOKEN ?? (yield* cliToken);
  });

  // Keyed by the token too: an own-account read (`x/2/users/me`, mentions) belongs to the X
  // connection behind one treg token, and a pasted new token must not be served the old one's.
  const cacheKey = (input: TregCall, auth: string | null) =>
    `${auth === null ? "-" : Hash.string(auth)} ${input.method ?? "GET"} ${input.endpoint} ${encodeJson(input.query ?? {})} ${encodeJson(input.body ?? null)}`;

  const readCache = Effect.fn("Treg.readCache")(
    function* (key: string, maxAge: Duration.Duration) {
      const rows = yield* sql<{ body_json: string; fetched_at: string }>`
        SELECT body_json, fetched_at FROM x_cache WHERE cache_key = ${key}
      `;
      const hit = rows[0];
      if (hit === undefined) return null;
      const age = DateTime.distance(DateTime.makeUnsafe(hit.fetched_at), yield* DateTime.now);
      if (Duration.isGreaterThan(age, maxAge)) return null;
      return yield* decodeJson(hit.body_json);
    },
    Effect.orElseSucceed(() => null),
  );

  const writeCache = Effect.fn("Treg.writeCache")(
    function* (key: string, body: unknown) {
      const at = DateTime.formatIso(yield* DateTime.now);
      yield* sql`
        INSERT INTO x_cache (cache_key, body_json, fetched_at) VALUES (${key}, ${encodeJson(body)}, ${at})
        ON CONFLICT(cache_key) DO UPDATE SET body_json = excluded.body_json, fetched_at = excluded.fetched_at
      `;
    },
    (effect) => Effect.ignore(effect),
  );

  const isCached = (input: TregCall) => {
    const maxAge = input.cacheFor;
    if (maxAge === undefined) return Effect.succeed(false);
    return Effect.gen(function* () {
      return (yield* readCache(cacheKey(input, yield* token), maxAge)) !== null;
    });
  };

  // The HTTP exchange itself; what it cost comes back with the response so the budget can settle it.
  const exchange = Effect.fn("Treg.exchange")(function* (input: TregCall, auth: string) {
    const method = input.method ?? (input.body === undefined ? "GET" : "POST");
    const url = new URL(`/call/${input.endpoint}`, TREG_BASE);
    for (const [k, v] of Object.entries(input.query ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
    let request = HttpClientRequest.make(method)(url.toString()).pipe(
      HttpClientRequest.setHeaders({ "X-Treg-Token": auth, Accept: "application/json" }),
    );
    if (input.body !== undefined) request = HttpClientRequest.bodyJsonUnsafe(request, input.body);

    const sent = yield* Effect.result(http.execute(request));
    if (Result.isFailure(sent)) {
      const error = new XApiError({
        endpoint: input.endpoint,
        reason: "http",
        status: null,
        detail: String(sent.failure).slice(0, 300),
      });
      // Cut after the request went out, treg may have served it: like the timeout, it costs its quote.
      return { value: error, costUsd: neverSent(sent.failure) ? 0 : (input.expectedCostUsd ?? 0) };
    }
    const response = sent.success;
    // undefined: the body was cut off mid-read or is not JSON (a proxy's error page). An empty
    // body (a 204) is null.
    const read = yield* response.text.pipe(Effect.orElseSucceed(() => null));
    const text = read ?? "";
    const body: unknown =
      read === null
        ? undefined
        : read === ""
          ? null
          : yield* decodeJson(read).pipe(Effect.orElseSucceed(() => undefined));
    // A 5xx or a treg-side refusal (502 "whose_error: treg") is never billed, so the quote
    // fallback applies only to answers the provider actually served.
    const billed = response.status < 500 && !UNBILLED_STATUSES.has(response.status);
    const cost = costOf(response.headers, body, billed ? (input.expectedCostUsd ?? 0) : 0);
    if (cost.source === "quote" && cost.costUsd > 0)
      yield* Effect.logDebug("treg sent no cost; charged the quote").pipe(
        Effect.annotateLogs({ endpoint: input.endpoint, costUsd: cost.costUsd }),
      );
    return {
      value: { status: response.status, text, body },
      costUsd: cost.costUsd,
    };
  });

  const call = Effect.fn("Treg.call")(
    function* (input: TregCall) {
      yield* Effect.annotateCurrentSpan({
        "x.purpose": input.purpose,
        "x.endpoint": input.endpoint,
        "x.expected_cost_usd": input.expectedCostUsd ?? 0,
      });
      const auth = yield* token;
      const key = cacheKey(input, auth);
      if (input.cacheFor !== undefined) {
        const cached = yield* readCache(key, input.cacheFor);
        if (cached !== null) {
          yield* Effect.annotateCurrentSpan({ "x.cached": true, "x.cost_usd": 0 });
          return { status: 200, body: cached, costUsd: 0, cached: true };
        }
      }
      if (input.cacheOnly === true) return { status: 204, body: null, costUsd: 0, cached: true };

      if (auth === null) {
        return yield* new XApiError({
          endpoint: input.endpoint,
          reason: "no_token",
          status: null,
          detail: "no treg token: paste one in Settings or run `treg login`",
        });
      }

      const expected = input.expectedCostUsd ?? 0;
      const { answer, charged } = yield* budget
        .spend(
          {
            expectedUsd: expected,
            provider: "treg",
            endpoint: input.endpoint,
            purpose: input.purpose,
          },
          exchange(input, auth).pipe(
            Effect.timeoutOrElse({
              duration: CALL_TIMEOUT,
              orElse: () =>
                Effect.succeed({
                  value: new XApiError({
                    endpoint: input.endpoint,
                    reason: "http",
                    status: null,
                    detail: `treg did not answer in ${Duration.format(CALL_TIMEOUT)}; a write may still have gone through`,
                  }),
                  costUsd: expected,
                }),
            }),
            // Beside the value, so a call that failed after it may have been served still reports its cost.
            Effect.map((r) => ({ ...r, value: { answer: r.value, charged: r.costUsd } })),
          ),
        )
        .pipe(
          Effect.catchTags({
            BudgetExceeded: (e) =>
              Effect.fail(
                new XApiError({
                  endpoint: input.endpoint,
                  reason: "budget",
                  status: null,
                  detail: e.message,
                }),
              ),
          }),
        );

      yield* Effect.annotateCurrentSpan({ "x.cached": false, "x.cost_usd": charged });
      if (charged > 0)
        yield* Metrics.increment(
          Metrics.xSpendUsd,
          { area: Metrics.purposeArea(input.purpose) },
          charged,
        );
      if (isXApiError(answer)) return yield* answer;
      const { status, text, body } = answer;
      if (status >= 400) {
        return yield* new XApiError({
          endpoint: input.endpoint,
          reason: "provider",
          status,
          detail: text.slice(0, 500),
        });
      }
      // Served and billed but unreadable: cached, it would read as an empty page until it expired.
      if (body === undefined)
        return yield* new XApiError({
          endpoint: input.endpoint,
          reason: "decode",
          status,
          detail: `unreadable answer: ${text.slice(0, 200)}`,
        });
      if (input.cacheFor !== undefined) yield* writeCache(key, body);
      return { status, body, costUsd: charged, cached: false };
    },
    (effect, input) =>
      Effect.onExit(effect, (exit) =>
        Metrics.increment(Metrics.xCallsTotal, {
          area: Metrics.purposeArea(input.purpose),
          outcome: Metrics.outcomeOf(exit),
        }),
      ),
  );

  return Treg.of({ call, isCached });
});

export const layer = Layer.effect(Treg, make);
