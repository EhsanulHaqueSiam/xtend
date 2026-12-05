import { WsRpcGroup } from "@xtend/contracts";
import * as Schema from "effect/Schema";
import type * as Rpc from "effect/rpc/Rpc";
import type * as RpcGroup from "effect/rpc/RpcGroup";

import { RATE_CARD } from "../x/XClient.ts";

export type Method = Rpc.Tag<RpcGroup.Rpcs<typeof WsRpcGroup>>;

/**
 * What the CLI and MCP may do with a method. `paid` names its price and is refused until the
 * caller confirms it; `when` limits that to payloads with that flag set. `click` writes to X
 * through the session view and stays the user's own click in the app. `app` belongs to the
 * desktop or a live socket.
 */
export type Access =
  | { readonly kind: "free"; readonly note?: string }
  | { readonly kind: "paid"; readonly cost: string; readonly when?: string }
  | { readonly kind: "click" | "app"; readonly why: string };

const free: Access = { kind: "free" };
const model: Access = { kind: "free", note: "one model call on your own login" };
const paid = (cost: string, when?: string): Access =>
  when === undefined ? { kind: "paid", cost } : { kind: "paid", cost, when };
const app = (why: string): Access => ({ kind: "app", why });

const usd = (n: number) => `$${n}`;
const post = `${usd(RATE_CARD.post)} a post, ${usd(RATE_CARD.postWithLink)} with a link (costs.quote kind post)`;
const search = `${usd(RATE_CARD.searchPage)} a search page unless cached (costs.quote kind search)`;
const trending = `${usd(RATE_CARD.trending)} unless cached (costs.quote kind trending)`;
const profile = `${usd(RATE_CARD.scraperProfile)} a profile unless cached (costs.quote kind profile)`;
const assistWithRead = `${usd(RATE_CARD.searchPage)} for the user's own posts unless seen or cached, plus one model call (costs.quote kind findKeywords)`;
const observed = app("only the desktop records what the session view saw");

// Exhaustive on purpose: a new rpc does not typecheck until it says what it costs an agent.
const ACCESS: { readonly [M in Method]: Access } = {
  "server.info": free,
  "observations.record": observed,
  "observations.listRecent": free,
  "settings.get": free,
  "settings.update": free,
  "spend.summary": free,
  "costs.quote": free,

  "compose.draftsList": free,
  "compose.draftCreate": free,
  "compose.draftUpdate": free,
  "compose.draftDelete": free,
  "compose.postNow": paid(
    `${post}; goes through the X API, so media, GIFs, communities and formatting need the app's Post now`,
  ),
  "compose.editPost": { kind: "click", why: "X's Edit post exists only in the session view" },
  "compose.assistHook": model,
  "compose.assistRewrite": model,
  "compose.assistThreadIdeas": model,
  "compose.assistContinue": model,
  "compose.assistVoiceMatch": paid(assistWithRead),
  "compose.assistArticle": model,
  "compose.mediaAdd": free,
  "compose.mediaRemove": free,
  "compose.generateCover": paid("one image generation through treg"),
  "compose.quote": free,
  "compose.context": free,

  "plan.slotsGet": free,
  "plan.slotsSet": free,
  "plan.queue": { kind: "free", note: `queued posts are paid at their slot: ${post}` },
  "plan.schedule": { kind: "free", note: `scheduled posts are paid at their time: ${post}` },
  "plan.unschedule": free,
  "plan.skip": free,
  "plan.runNow": paid(post),
  "plan.runsList": free,
  "plan.calendar": free,
  "plan.heatmap": free,
  "plan.ready": free,

  "analyze.data": free,
  "analyze.refresh": paid("own profile and timeline pages (costs.quote kind analyzeRefresh)"),
  "analyze.engagers": free,
  "analyze.themes": model,
  "analyze.competitors": free,
  "analyze.competitorFetch": paid(
    "the handle's profile and posts (costs.quote kind competitorFetch)",
  ),
  "analyze.ask": model,
  "analyze.refreshNonPublic": paid("one analytics read per own post of the last 30 days"),
  "analyze.nightlySet": {
    kind: "free",
    note: "turning it on runs the paid private-metrics read every night",
  },
  "analyze.postStrip": free,

  "scores.report": free,
  "scores.run": paid("profile plus follower pages (costs.quote kind scoreRun)"),
  "scores.watchList": free,
  "scores.watchAdd": free,
  "scores.watchRemove": free,
  "scores.trending": paid(trending),

  "library.search": paid(search),
  "library.save": free,
  "library.savedList": free,
  "library.savedIds": free,
  "library.savedSetNote": free,
  "library.savedDelete": free,
  "library.getSavedPost": free,
  "library.collectionsList": free,
  "library.collectionCreate": free,
  "library.collectionRename": free,
  "library.collectionDelete": free,
  "library.collectionRemovePost": free,
  "library.collectionAddPosts": free,
  "library.picksGet": free,
  "library.picksFetch": paid(
    "one search per keyword not fetched today (costs.quote kind picksFetch)",
  ),
  "library.pickWhy": model,
  "library.pickDraft": model,
  "library.suggestedDraftSave": free,
  "library.trends": paid(trending),
  "library.trendIdeas": paid(`${trending}, plus one model call`),
  "library.browse": free,
  "library.detectPatterns": model,
  "library.writeInFormat": model,
  "library.staffPicks": free,
  "library.staffPicksFetch": paid(`${search}, one per pick still missing its post`),
  "library.generateReady": paid(
    `${trending} when nothing seen yet ranks your topics, plus one model call`,
  ),
  "library.forYou": free,

  "search.savedList": free,
  "search.save": free,
  "search.unsave": free,

  "engage.targets": paid("one search per keyword (costs.quote kind engageTargets)", "refresh"),
  "engage.draftReply": model,
  "engage.readPost": model,
  "engage.reply": paid(`${post}; the X API, since the session replies only for a click in the app`),
  "engage.like": paid(
    `${usd(RATE_CARD.like)} (costs.quote kind like); the X API, since the session likes only for a click in the app`,
  ),
  "engage.findKeywords": paid(assistWithRead),
  "engage.mentions": paid(
    `${usd(RATE_CARD.readPage)} for one page of newer mentions (costs.quote kind mentions)`,
    "refresh",
  ),
  "engage.mentionHandled": free,
  "engage.inbox": free,
  "engage.followUpClose": free,
  "engage.nicheProfile": free,
  "engage.nicheRebuild": model,
  "engage.dms": paid("the DM events page; its quoteUsd says the price", "load"),

  "leads.peopleList": free,
  "leads.peopleByHandles": free,
  "leads.personGet": free,
  "leads.personProfile": paid(profile),
  "leads.personAdd": free,
  "leads.personUpdate": free,
  "leads.draftDm": model,
  "leads.sendDm": paid(
    `${usd(RATE_CARD.dm)} (costs.quote kind dm); the X API, since the session sends only for a click in the app`,
  ),
  "leads.listsList": free,
  "leads.listCreate": free,
  "leads.listPreview": paid(`${search}, plus a profile per author when bio keywords need one`),
  "leads.listAddAll": free,
  "leads.listAddPeople": free,
  "leads.listRemovePerson": free,
  "leads.agentsList": free,
  "leads.agentUpsert": free,
  "leads.agentRun": paid(
    `${search}, ${usd(RATE_CARD.scraperProfile)} a new author's profile when it drops bots, and one model call`,
  ),
  "leads.agentSuggest": model,
  "leads.newFollowers": paid(
    `${usd(RATE_CARD.followersPage)} a followers page (costs.quote kind followersPage)`,
  ),
  "leads.engagersQuote": free,
  "leads.engagers": paid("one engagers page; leads.engagersQuote says the price"),
  "leads.latestPost": paid(`the person's posts page (costs.quote kind userPosts)`, "fromX"),
  "leads.draftReply": model,
  "leads.sendReply": paid(
    `${post}; the X API, since the session replies only for a click in the app`,
  ),

  "automate.rulesList": free,
  "automate.ruleUpsert": {
    kind: "free",
    note: "an enabled rule without dryRun spends on the service's clock, up to its own budget",
  },
  "automate.ruleDelete": free,
  "automate.ruleRunNow": paid("what the rule's firings cost; automate.preview prices them"),
  "automate.preview": free,
  "automate.runsList": free,
  "automate.pendingList": free,
  "automate.pendingApprove": paid("the firing's own price, shown in automate.pendingList"),
  "automate.pendingDismiss": free,
  "automate.dryRun7d": free,
  "automate.webhookInfo": free,

  "desktop.subscribeCommands": app("the desktop's command stream"),
  "desktop.completeCommand": app("the desktop answers its own commands"),
  "events.subscribe": app("a live stream for the app's socket"),
  "accounts.list": free,
  "accounts.create": free,
  "accounts.select": free,
  "devices.list": free,
  "devices.hello": app("each app window registers itself"),
  "devices.update": free,
  "devices.remove": free,
  "devices.pair": free,
  "marks.forPosts": free,
  "pool.trends": free,
  "triage.paths": free,
  "triage.context": free,
  "triage.prepare": free,
  "xSettings.seen": observed,
  "xSettings.changes": free,
};

export const isMethod = (name: string): name is Method => Object.hasOwn(ACCESS, name);

const label = (access: Access) =>
  access.kind === "paid"
    ? `paid${access.when === undefined ? "" : ` with ${access.when}`}: ${access.cost}`
    : access.kind === "free"
      ? `free${access.note === undefined ? "" : `; ${access.note}`}`
      : `${access.kind === "click" ? "click only" : "app only"}: ${access.why}`;

/** Every method whose name starts with `prefix`, with what it costs. */
export const listMethods = (prefix = "") =>
  (Object.keys(ACCESS) as Array<Method>)
    .filter((m) => m.startsWith(prefix))
    .map((method) => ({ method, access: label(ACCESS[method]) }));

/** One method's access and its payload as JSON Schema, from the contract itself. */
export const describeMethod = (method: Method) => {
  const rpc = WsRpcGroup.requests.get(method);
  const doc = rpc === undefined ? undefined : Schema.toJsonSchemaDocument(rpc.payloadSchema);
  return {
    method,
    access: label(ACCESS[method]),
    payload:
      doc === undefined || Object.keys(doc.definitions).length === 0
        ? doc?.schema
        : { ...doc.schema, $defs: doc.definitions },
  };
};

/**
 * Why a call may not run as asked, or null to run it. A paid call needs `confirmed` (the
 * caller has shown the price and the user agreed), as a click needs the priced button.
 */
export const refusal = (
  name: string,
  payload: Readonly<Record<string, unknown>>,
  confirmed: boolean,
): string | null => {
  if (!isMethod(name)) return `unknown method ${name}; list them with methods`;
  const access = ACCESS[name];
  switch (access.kind) {
    case "free":
      return null;
    case "click":
    case "app":
      return `${name} is ${label(access)}`;
    case "paid": {
      const charged = access.when === undefined || payload[access.when] === true;
      return !charged || confirmed
        ? null
        : `${name} is ${label(access)}. Tell the user the price; run it again confirmed once they agree.`;
    }
  }
};
