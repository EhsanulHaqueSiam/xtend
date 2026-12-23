/**
 * Model test of the post queue: the real Scheduler, Publisher, DraftStore, SlotStore, XClient,
 * Treg and Budget on in-memory SQLite, with every fiber scheduled by tear and treg answered by the
 * test. Run with `pnpm --filter xtend test:tear` (Bun on PATH). Nothing reaches treg or X: the
 * HttpClient below holds each request open until an `answer` step says how treg replied.
 */
// First: it picks the SQLite Bun loads, before anything opens a database.
import "../../scripts/bun-sqlite.mjs";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { TaskHostScheduler } from "@anomaly/tear/host";
import { assert, choice, host, knownBug, test, type Choice } from "@anomaly/tear/mbt";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as References from "effect/References";
import * as EffectScheduler from "effect/Scheduler";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";

import * as Budget from "../budget/Budget.ts";
import * as Events from "../events/Events.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as SettingsStore from "../settings/SettingsStore.ts";
import * as TokenCipher from "../settings/TokenCipher.ts";
import * as XClient from "../x/XClient.ts";
import * as DraftStore from "./DraftStore.ts";
import * as Publisher from "./Publisher.ts";
import * as Scheduler from "./Scheduler.ts";
import * as SessionPosting from "./SessionPosting.ts";
import * as SlotStore from "./SlotStore.ts";
import { articlesStub, desktopStub } from "./testStubs.ts";

/** How treg answers a post: accepted, refused by X (billed), down (not billed), or cut after it served. */
type How = "ok" | "refused" | "outage" | "cut";

type Act =
  | { readonly op: "create" | "tick" }
  | {
      readonly op: "edit" | "delete" | "queue" | "skip" | "unschedule" | "runNow" | "scheduleNow";
      readonly tag: string;
    }
  | { readonly op: "advance"; readonly minutes: number }
  | { readonly op: "answer"; readonly call: number; readonly how: How }
  | { readonly op: "budget"; readonly usd: number };

type Reply = { readonly ok: boolean; readonly defect?: string };

interface Snap {
  readonly drafts: ReadonlyArray<{
    readonly tag: string;
    readonly status: string;
    readonly error: boolean;
    readonly attempts: number;
  }>;
  readonly spend: { readonly rows: number; readonly usd: number };
}

/**
 * What treg and the user did, in order: the fake treg's ledger plus the user's commits. `lost` is a
 * call the service stopped waiting for (treg's timeout); like `cut`, treg may have served it.
 */
type Entry =
  | {
      readonly kind: "request";
      readonly call: number;
      readonly tag: string;
      readonly text: string;
      /** Over the budget counting what treg billed; and counting only what Xtend could know it billed. */
      readonly overBudget: boolean;
      readonly overKnown: boolean;
    }
  | {
      readonly kind: "answer";
      readonly call: number;
      readonly tag: string;
      readonly text: string;
      readonly how: How | "lost";
    }
  | { readonly kind: "edit"; readonly tag: string }
  /**
   * A user action that takes the draft off the queue (park: unschedule, delete) or puts it back
   * (unpark), as it starts, commits, or fails. `warned` when the draft said its last send may
   * already be on X.
   */
  | {
      readonly kind: "park" | "unpark";
      readonly tag: string;
      readonly op: number;
      readonly phase: "begin" | "commit" | "abort";
      readonly warned: boolean;
    };

interface Call {
  readonly tag: string;
  readonly quote: number;
  /** What treg billed; null while open. */
  billed: number | null;
  cut: boolean;
  readonly answer: Deferred.Deferred<How>;
}

const START = Date.parse("2026-06-01T12:13:00.000Z");
// Slots in UTC just after START, so advancing the clock reaches them.
const SLOTS = [12 * 60 + 20, 12 * 60 + 40, 13 * 60, 13 * 60 + 20].map((minuteOfDay) => ({
  weekdayMask: 127,
  minuteOfDay,
}));
const PLANTED = "claim-always-wins";
/**
 * Treg's timeout charges a post its quote since treg may have served it, but a cut connection
 * after the request went out charges nothing, though Publisher too treats it as maybe posted.
 * Filed as https://github.com/EhsanulHaqueSiam/xtend/issues/276; masked until it is fixed.
 */
const CUT_UNBILLED = "cut-connection-not-billed";
const CUT_UNBILLED_ISSUE = { issue: "#276" };

const decoder = new TextDecoder();
const decodePost = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ text: Schema.String })),
);

/**
 * Runs every fiber step as a task tear picks, so `--schedule pct` explores fiber interleavings.
 * shortcut: tear's own EffectHostScheduler needs effect 4.1 or later and this repo pins 4.0.5;
 * switch to it when effect is upgraded. Yields every 64 ops (Effect's default is 2048) so tear
 * sees more of the points where production could preempt a fiber.
 */
const fiberScheduler = (tasks: TaskHostScheduler): EffectScheduler.Scheduler => {
  let fibers = 0;
  return {
    executionMode: "async",
    shouldYield: (fiber) => fiber.currentOpCount >= 64,
    makeDispatcher: () => {
      const label = `fiber-${++fibers}`;
      return { scheduleTask: (task) => void tasks.defer(label, task), flush: () => {} };
    },
  };
};

/** Effect's Clock on virtual time that moves only when the test advances it. */
class VirtualClock implements Clock.Clock {
  private sleeps: Array<{ readonly due: number; readonly wake: () => void }> = [];
  private now = START;
  currentTimeMillisUnsafe = () => this.now;
  currentTimeMillis = Effect.sync(() => this.now);
  currentTimeNanosUnsafe = () => BigInt(this.now) * 1_000_000n;
  currentTimeNanos = Effect.sync(() => this.currentTimeNanosUnsafe());
  monotonicTimeNanosUnsafe = () => this.currentTimeNanosUnsafe();
  monotonicTimeNanos = this.currentTimeNanos;
  sleep = (duration: Duration.Duration) =>
    Effect.callback<void>((resume) => {
      const entry = {
        due: this.now + Duration.toMillis(duration),
        wake: () => resume(Effect.void),
      };
      this.sleeps.push(entry);
      return Effect.sync(() => {
        this.sleeps = this.sleeps.filter((s) => s !== entry);
      });
    });
  /** Moves time forward and wakes every sleep due by then, earliest first. */
  advance(ms: number): void {
    this.now += ms;
    const due = this.sleeps.filter((s) => s.due <= this.now).toSorted((a, b) => a.due - b.due);
    this.sleeps = this.sleeps.filter((s) => s.due > this.now);
    for (const s of due) s.wake();
  }
}

class Queue {
  readonly tasks = new TaskHostScheduler();
  readonly clock = new VirtualClock();
  private readonly root = Context.make(EffectScheduler.Scheduler, fiberScheduler(this.tasks)).pipe(
    Context.add(Clock.Clock, this.clock),
  );
  readonly calls = new Map<number, Call>();
  readonly log: Array<Entry> = [];
  /** Live drafts by tag (created, not deleted), with their text version. */
  readonly drafts = new Map<string, { id: string; version: number }>();
  readonly defects: Array<string> = [];
  budget = 0.05;
  private created = 0;
  private ops = 0;
  private scope!: Scope.Closeable;
  private context!: Context.Context<Services>;
  private readonly bug: boolean;

  constructor(bug: boolean) {
    this.bug = bug;
  }

  /** The fake treg: each post stays open until the test answers it. */
  private readonly treg = HttpClient.make((request) => {
    const self = this;
    return Effect.gen(function* () {
      const body = request.body._tag === "Uint8Array" ? decoder.decode(request.body.body) : "";
      if (!request.url.endsWith("/call/x/2/tweets"))
        return yield* Effect.die(`unexpected treg call ${request.url}`);
      const { text } = decodePost(body);
      const tag = text.split(" ")[0]!;
      const quote = XClient.postCostUsd(text);
      let committed = 0;
      let known = 0;
      for (const c of self.calls.values()) {
        committed += c.billed ?? c.quote;
        known += c.cut ? 0 : (c.billed ?? c.quote);
      }
      const id = self.calls.size + 1;
      const call: Call = {
        tag,
        quote,
        billed: null,
        cut: false,
        answer: yield* Deferred.make<How>(),
      };
      self.calls.set(id, call);
      self.log.push({
        kind: "request",
        call: id,
        tag,
        text,
        overBudget: committed + quote > self.budget + 1e-9,
        overKnown: known + quote > self.budget + 1e-9,
      });
      const how = yield* Deferred.await(call.answer).pipe(
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            call.billed = quote;
            self.log.push({ kind: "answer", call: id, tag, text, how: "lost" });
          }),
        ),
      );
      call.billed = how === "outage" ? 0 : quote;
      call.cut = how === "cut";
      self.log.push({ kind: "answer", call: id, tag, text, how });
      if (how === "cut")
        return yield* new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({ request, description: "connection reset" }),
        });
      const status = { ok: 200, refused: 403, outage: 503 }[how];
      const json =
        how === "ok"
          ? { data: { id: String(1990000000000000000n + BigInt(id)), text } }
          : { detail: how };
      return HttpClientResponse.fromWeb(
        request,
        Response.json(json, {
          status,
          headers: how === "outage" ? {} : { "x-treg-cost-usd": String(quote) },
        }),
      );
    });
  });

  /** Runs `effect` on tear's task scheduler and the virtual clock until it settles. */
  private run<A, E>(effect: Effect.Effect<A, E>): Promise<A> {
    return this.tasks.run(() => Effect.runPromiseWith(this.root)(effect));
  }

  async open(): Promise<void> {
    const self = this;
    await this.run(
      Effect.gen(function* () {
        self.scope = yield* Scope.make();
        self.context = yield* Layer.buildWithScope(services(self.treg, self.bug), self.scope);
        yield* Effect.gen(function* () {
          const settings = yield* SettingsStore.SettingsStore;
          yield* settings.update({
            tregToken: "fake",
            monthlyBudgetUsd: self.budget,
            sessionPostingEnabled: false,
            timeZone: "UTC",
          });
          yield* (yield* SlotStore.SlotStore).replace(SLOTS);
        }).pipe(Effect.provide(self.context));
      }),
    );
  }

  close(): Promise<void> {
    return this.run(Scope.close(this.scope, Exit.void));
  }

  act(a: Act): Promise<Reply> {
    const self = this;
    const id = "tag" in a ? (this.drafts.get(a.tag)?.id ?? "") : "";
    const tag = "tag" in a ? a.tag : "";
    const user = <A, E, R>(
      kind: "park" | "unpark",
      warned: boolean,
      effect: Effect.Effect<A, E, R>,
    ) => {
      const op = ++self.ops;
      const push = (phase: "begin" | "commit" | "abort") =>
        Effect.sync(() => self.log.push({ kind, tag, op, phase, warned }));
      return push("begin").pipe(
        Effect.andThen(effect),
        Effect.tap(() => push("commit")),
        Effect.onError(() => push("abort")),
      );
    };
    // Ticks and Post now run on their own fibers, as the loop and an RPC do; they may wait on treg.
    const fork = <A, E>(effect: Effect.Effect<A, E, Services>) =>
      effect.pipe(
        Effect.catchCause((cause) =>
          Effect.sync(() => {
            if (Cause.hasDies(cause)) self.defects.push(Cause.pretty(cause).slice(0, 300));
          }),
        ),
        Effect.forkIn(self.scope),
        Effect.as(true),
      );
    const program = Effect.gen(function* () {
      const drafts = yield* DraftStore.DraftStore;
      const scheduler = yield* Scheduler.Scheduler;
      switch (a.op) {
        case "create": {
          const tag = `d${++self.created}`;
          const d = yield* drafts.create({ blocks: [{ text: `${tag} v0` }] });
          self.drafts.set(tag, { id: d.id, version: 0 });
          return true;
        }
        case "edit": {
          const draft = self.drafts.get(a.tag)!;
          yield* drafts.update(id, { blocks: [{ text: `${a.tag} v${draft.version + 1}` }] });
          draft.version++;
          self.log.push({ kind: "edit", tag });
          return true;
        }
        case "delete":
          yield* user("park", false, drafts.remove(id));
          self.drafts.delete(a.tag);
          return true;
        case "unschedule":
          yield* user("park", false, drafts.reschedule(id, null));
          return true;
        case "queue":
        case "skip":
        case "scheduleNow": {
          const warned = (yield* drafts.get(id)).error?.includes("may already be on X") === true;
          const at = DateTime.formatIso(yield* DateTime.now);
          yield* user(
            "unpark",
            warned,
            a.op === "queue"
              ? scheduler.queue(id)
              : a.op === "skip"
                ? scheduler.skip(id)
                : drafts.reschedule(id, at),
          );
          return true;
        }
        case "runNow":
          return yield* fork(scheduler.runNow(id));
        case "tick":
          return yield* fork(scheduler.tick);
        case "advance":
          self.clock.advance(a.minutes * 60_000);
          return true;
        case "answer":
          return yield* Deferred.succeed(self.calls.get(a.call)!.answer, a.how);
        case "budget":
          yield* (yield* SettingsStore.SettingsStore).update({ monthlyBudgetUsd: a.usd });
          self.budget = a.usd;
          return true;
      }
    });
    return this.run(
      program.pipe(
        Effect.map((ok): Reply => ({ ok })),
        Effect.catchCause((cause) =>
          Effect.succeed<Reply>(
            Cause.hasDies(cause)
              ? { ok: false, defect: Cause.pretty(cause).slice(0, 300) }
              : { ok: false },
          ),
        ),
        Effect.provide(this.context),
      ),
    );
  }

  /** Read at quiet on Effect's own runtime: tear's scheduler must not see observation as work. */
  observe(): Promise<Snap> {
    return Effect.runPromise(
      Effect.gen(function* () {
        const drafts = yield* (yield* DraftStore.DraftStore).list;
        const sql = yield* SqlClient.SqlClient;
        const [spend] = yield* sql<{ rows: number; usd: number }>`
          SELECT COUNT(*) AS rows, COALESCE(SUM(cost_usd), 0) AS usd FROM spend_log
        `;
        return {
          drafts: drafts
            .map((d) => ({
              tag: (d.blocks[0]?.text ?? "").split(" ")[0]!,
              status: d.status,
              error: d.error !== null,
              attempts: d.attempts,
            }))
            .toSorted((x, y) => x.tag.localeCompare(y.tag)),
          spend: { rows: spend?.rows ?? 0, usd: spend?.usd ?? 0 },
        };
      }).pipe(Effect.provide(this.context), Effect.orDie),
    );
  }
}

const services = (treg: HttpClient.HttpClient, bug: boolean) => {
  // The planted bug: a claim that always wins lets two publishers post one draft.
  const drafts = bug
    ? Layer.effect(
        DraftStore.DraftStore,
        Effect.gen(function* () {
          const real = yield* DraftStore.DraftStore;
          return DraftStore.DraftStore.of({
            ...real,
            claim: Effect.fn("DraftStore.claim")(function* (id: string, due?: string) {
              yield* real.claim(id, due);
              return true;
            }),
          });
        }),
      ).pipe(Layer.provide(DraftStore.layer))
    : DraftStore.layer;
  return Scheduler.layerService.pipe(
    Layer.provideMerge(Publisher.layer),
    Layer.provideMerge(
      Layer.mergeAll(drafts, SessionPosting.layer, SlotStore.layer, articlesStub, XClient.layer),
    ),
    Layer.provideMerge(Budget.layer),
    Layer.provideMerge(SettingsStore.layer),
    Layer.provideMerge(
      Layer.mergeAll(
        Sqlite.layerMemory,
        NodeCrypto.layer,
        TokenCipher.layerTest,
        Events.layer,
        Path.layer,
        FileSystem.layerNoop({}),
        Layer.succeed(HttpClient.HttpClient)(treg),
        Layer.succeed(References.MinimumLogLevel, "None"),
        desktopStub([], () => Effect.die("session posting is off in this test")),
      ),
    ),
  );
};
type Services = Layer.Success<ReturnType<typeof services>>;

const queueHost = host<Queue, Act, Reply, Snap>({
  open: async (ctx) => {
    const app = new Queue(ctx.bug === PLANTED);
    await app.open();
    return app;
  },
  act: (app, a) => app.act(a),
  observe: (app) => app.observe(),
  scheduler: (app) => app.tasks,
  close: (app) => app.close(),
});

/** What the ledger says about one draft so far; X's view is per text, since an edit is a new post. */
interface Seen {
  open: number;
  /** Texts X accepted, and texts a send may have put on X. */
  confirmed: Set<string>;
  maybe: Set<string>;
  /** Off the queue by the user's last action; null when two of their actions raced. */
  parked: boolean | null;
  /** User actions in flight, and whether another began or ended meanwhile. */
  active: Map<number, boolean>;
  failed: boolean;
}

export default test<Act, Record<string, never>, { q: typeof queueHost }>({
  id: "compose-queue",
  description: "Drafts queued, edited, deleted and posted while ticks race and treg answers late",
  maxSteps: 24,
  concurrency: 2,
  bug: PLANTED,
  // Each state a post can end a step in, so a run that stops reaching one fails instead of passing.
  cover: { posting: 5, posted: 5, failed: 1, retrying: 1 },
  hosts: { q: queueHost },
  state: () => ({}),

  choices(w): Array<Choice<Act>> {
    const app = w.apps.q;
    const out: Array<Choice<Act>> = [choice<Act>({ op: "tick" }, 4)];
    if (app.drafts.size < 3) out.push(choice<Act>({ op: "create" }, 3));
    for (const tag of app.drafts.keys()) {
      for (const op of ["edit", "delete", "unschedule", "runNow"] as const)
        out.push(choice<Act>({ op, tag }));
      // As in the app, which offers no way back onto the queue while a draft is posting: a click
      // then would be aimed at a send whose outcome the user has not seen yet.
      const status = w.snapshots.q.drafts.find((d) => d.tag === tag)?.status;
      if (status === "posting") continue;
      out.push(choice<Act>({ op: "queue", tag }), choice<Act>({ op: "skip", tag }));
      out.push(choice<Act>({ op: "scheduleNow", tag }, 2));
    }
    // 3 minutes passes treg's 2-minute timeout, 6 the 5-minute retry backoff, 20 the next slot.
    for (const minutes of [3, 6, 20]) out.push(choice<Act>({ op: "advance", minutes }));
    for (const [call, c] of app.calls)
      if (c.billed === null)
        for (const how of ["ok", "refused", "outage", "cut"] as const)
          out.push(choice<Act>({ op: "answer", call, how }, how === "ok" ? 4 : 2));
    for (const usd of [0.02, 1]) out.push(choice<Act>({ op: "budget", usd }));
    return out;
  },

  act(w, a) {
    w.hosts.q.send(a);
  },

  reply(_w, _sent, reply) {
    const r = reply as Reply;
    assert(r.defect === undefined, "no-defect", r.defect ?? "");
  },

  check(w) {
    const app = w.apps.q;
    assert(app.defects.length === 0, "no-defect", app.defects[0] ?? "");
    const seen = new Map<string, Seen>();
    const of = (tag: string) => {
      const s = seen.get(tag) ?? {
        open: 0,
        confirmed: new Set(),
        maybe: new Set(),
        parked: false,
        active: new Map(),
        failed: false,
      };
      seen.set(tag, s);
      return s;
    };
    for (const e of app.log) {
      const s = of(e.tag);
      if (e.kind === "request") {
        assert(
          !s.confirmed.has(e.text),
          "posted-once",
          `${e.tag} went to X again after X accepted it`,
        );
        assert(
          !s.maybe.has(e.text),
          "unconfirmed-not-resent",
          `${e.tag} was resent unasked after a send that may be on X`,
        );
        assert(
          s.open === 0,
          "one-send-at-a-time",
          `${e.tag} was sent while its last send was open`,
        );
        assert(
          s.parked !== true,
          "parked-never-posts",
          `${e.tag} went to X after the user unscheduled or deleted it`,
        );
        if (e.overBudget && !e.overKnown) knownBug(CUT_UNBILLED, CUT_UNBILLED_ISSUE);
        assert(
          !e.overBudget,
          "within-budget",
          `${e.tag} was sent past the monthly budget treg billed against`,
        );
        s.open++;
        s.failed = false;
      } else if (e.kind === "answer") {
        s.open--;
        if (e.how === "ok") s.confirmed.add(e.text);
        if (e.how === "cut" || e.how === "lost") s.maybe.add(e.text);
        s.failed = e.how !== "ok";
      } else if (e.kind === "edit") {
        s.failed = false;
      } else {
        // Any user action on the draft since the failure is theirs to judge. Re-queueing counts
        // from the click, since a tick may post before the commit returns; taking off the queue
        // from its commit. When two actions overlap, which committed last is unknown.
        s.failed = false;
        for (const op of s.active.keys()) if (op !== e.op) s.active.set(op, true);
        if (e.phase === "begin") {
          s.active.set(e.op, false);
          if (e.kind === "unpark") s.parked = false;
          // Re-queueing a draft that warned it may be on X is the user's own retry.
          if (e.kind === "unpark" && e.warned) {
            s.confirmed.clear();
            s.maybe.clear();
          }
        } else {
          const raced = s.active.get(e.op) === true;
          s.active.delete(e.op);
          if (e.phase === "commit") s.parked = raced ? null : e.kind === "park";
        }
      }
    }

    const snap = w.snapshots.q;
    const tags = snap.drafts.map((d) => d.tag);
    assert(
      JSON.stringify(tags) === JSON.stringify([...app.drafts.keys()].toSorted()),
      "drafts-kept",
      `the queue holds ${tags.join(",")} but the user kept ${[...app.drafts.keys()].join(",")}`,
    );
    for (const d of snap.drafts) {
      const s = of(d.tag);
      w.collect(d.status === "queued" && d.attempts > 0 ? "retrying" : d.status);
      if (d.status === "posting")
        assert(s.open > 0, "posting-has-call", `${d.tag} is stuck posting with no call open`);
      if (d.status === "posted")
        assert(
          s.confirmed.size > 0,
          "posted-confirmed",
          `${d.tag} shows posted but X never accepted it`,
        );
      if (s.failed)
        assert(
          (d.status === "failed" || d.status === "queued") && d.error,
          "failure-visible",
          `${d.tag} failed to post but shows ${d.status}${d.error ? "" : " with no error"}`,
        );
    }

    // Xtend charges the quote for a call it gave up on, which treg may not have billed: the log
    // may read high by those, never low, and never holds a call twice.
    const calls = [...app.calls.values()];
    const billed = calls.filter((c) => (c.billed ?? 0) > 0);
    const billedUsd = billed.reduce((sum, c) => sum + (c.billed ?? 0), 0);
    const quotedUsd = calls.reduce((sum, c) => sum + c.quote, 0);
    const missing = snap.spend.rows < billed.length || snap.spend.usd < billedUsd - 1e-9;
    if (missing && snap.spend.rows >= billed.filter((c) => !c.cut).length)
      knownBug(CUT_UNBILLED, CUT_UNBILLED_ISSUE);
    assert(
      !missing,
      "spend-logged",
      `treg billed ${billed.length} calls ($${billedUsd.toFixed(3)}) but the spend log has ${snap.spend.rows} ($${snap.spend.usd.toFixed(3)})`,
    );
    assert(
      snap.spend.rows <= calls.length && snap.spend.usd <= quotedUsd + 1e-9,
      "spend-logged-once",
      `${calls.length} calls quoted $${quotedUsd.toFixed(3)} but the spend log has ${snap.spend.rows} ($${snap.spend.usd.toFixed(3)})`,
    );
  },
});
