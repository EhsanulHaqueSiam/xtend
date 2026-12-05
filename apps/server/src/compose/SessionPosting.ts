import {
  type ArticlePart,
  ComposeError,
  DESKTOP_COMMAND_LIMIT_MS,
  type DesktopUnavailableError,
  type DraftPoll,
  isComposeError,
  type PickedGif,
  type PostCommunity,
  type PostEdit,
  type ReplySettings,
  type TextStyle,
} from "@xtend/contracts";
import * as Context from "effect/Context";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as DesktopChannel from "../desktop/DesktopChannel.ts";
import * as SettingsStore from "../settings/SettingsStore.ts";

const SESSION_POSTING_OFF =
  "Session actions are off in Settings; turn them on to go through your x.com session";
const NOT_A_CLICK =
  "Session actions act only for your click in the app, never for the CLI, MCP or HTTP API";

/**
 * True for a call that is not the user's click in the app: the HTTP API, so the CLI, MCP and
 * scripts. Its likes, replies, DMs and posts take the X API, and session-only actions refuse.
 */
export const Unattended = Context.Reference<boolean>("xtend/compose/SessionPosting/Unattended", {
  defaultValue: () => false,
});

/** A clicked action within this gap of the last one, or over the hourly count, is refused. */
const PACE_GAP_MS = 8_000;
const PACE_PER_HOUR = 30;

/** True when the session never pressed anything (off, paced, no desktop), so another lane cannot double-post. */
export const notAttempted = (e: ComposeError | DesktopUnavailableError) =>
  e._tag === "ComposeError" || e.reason === "no_desktop" || e.reason === "not_attempted";

/**
 * Posting through the desktop's x.com session view: the free lane for what the user clicks, poll
 * and reply setting included, and the only path for media until treg uploads it, and for a GIF
 * from X's own search. Refuses while
 * session actions are off. `paced` writes keep a human pace so clicks never look like a script.
 */
export class SessionPosting extends Context.Service<
  SessionPosting,
  {
    /**
     * The desktop's own error comes through as is: the publisher must tell a desktop that never
     * got the post from one that went quiet after it may have clicked Post.
     */
    readonly post: (input: {
      readonly text: string;
      readonly mediaPaths: ReadonlyArray<string>;
      /** Each file's alt text, typed in X's own image description; "" leaves one without. */
      readonly alts?: ReadonlyArray<string>;
      readonly replyToPostId?: string;
      /** Picked in X's own composer before Post; X's default (everyone) when absent. */
      readonly replySettings?: ReplySettings;
      readonly poll?: DraftPoll;
      /** Picked from X's own GIF search in its composer, before the text. */
      readonly gif?: PickedGif;
      /** The audience picked in X's own composer, first of all. */
      readonly community?: PostCommunity;
      /** Bold and italic, applied with X's own composer controls as the text goes in. */
      readonly styles?: ReadonlyArray<TextStyle>;
      readonly paced?: boolean;
    }) => Effect.Effect<{ readonly postId: string }, ComposeError | DesktopUnavailableError>;
    /**
     * Edits the user's own post through X's own Edit post in the session view, for their click on
     * Update, at the same human pace. The session is the only lane: treg's X post create (X's
     * POST /2/tweets) takes no edit. An error changed nothing; a null id may have (see the rpc).
     */
    readonly edit: (
      input: PostEdit,
    ) => Effect.Effect<{ readonly postId: string | null }, ComposeError>;
    /** Presses X's own like on the post in the session view, at human pace. */
    readonly like: (postId: string) => Effect.Effect<void, ComposeError | DesktopUnavailableError>;
    /** Sends a DM through X's own message composer in the session view, at the same human pace. */
    readonly dm: (
      userId: string,
      text: string,
    ) => Effect.Effect<void, ComposeError | DesktopUnavailableError>;
    /**
     * Publishes an Article through X's own editor in the session view, for the user's click: the
     * body goes in as one paste of `html`. Shares the human pace with posts.
     */
    readonly article: (input: {
      readonly title: string;
      readonly parts: ReadonlyArray<ArticlePart>;
      readonly coverPath?: string;
      readonly replySettings: ReplySettings;
      readonly caption?: string;
    }) => Effect.Effect<{ readonly postId: string }, ComposeError | DesktopUnavailableError>;
    /** Points the session view at a URL (used to hand a freshly posted link card to the desktop). */
    readonly navigate: (url: string) => Effect.Effect<void, ComposeError>;
  }
>()("xtend/compose/SessionPosting") {}

const make = Effect.gen(function* () {
  const desktop = yield* DesktopChannel.DesktopChannel;
  const settings = yield* SettingsStore.SettingsStore;
  const fail = (operation: string) => (cause: { readonly message: string }) =>
    isComposeError(cause) ? cause : new ComposeError({ operation, detail: cause.message });

  const requireEnabled = Effect.gen(function* () {
    if (yield* Unattended)
      return yield* new ComposeError({ operation: "sessionPost", detail: NOT_A_CLICK });
    const { sessionPostingEnabled } = yield* settings.get;
    if (!sessionPostingEnabled)
      return yield* new ComposeError({ operation: "sessionPost", detail: SESSION_POSTING_OFF });
  });

  // Instants of paced writes in the last hour; a thread's blocks are one click and skip this.
  const paced: Array<number> = [];
  const humanPace = Effect.map(Clock.currentTimeMillis, (now) => {
    while (paced.length > 0 && paced[0]! < now - 3_600_000) paced.shift();
    const last = paced.at(-1);
    if (last !== undefined && now - last < PACE_GAP_MS)
      return `Human pace: wait ${Math.ceil((PACE_GAP_MS - (now - last)) / 1000)}s`;
    if (paced.length >= PACE_PER_HOUR)
      return `Human pace: ${PACE_PER_HOUR} an hour; next in ${Math.ceil((paced[0]! + 3_600_000 - now) / 60_000)}m`;
    paced.push(now);
    return null;
  });

  const post = Effect.fn("SessionPosting.post")(function* (input: {
    readonly text: string;
    readonly mediaPaths: ReadonlyArray<string>;
    readonly alts?: ReadonlyArray<string>;
    readonly replyToPostId?: string;
    readonly replySettings?: ReplySettings;
    readonly poll?: DraftPoll;
    readonly gif?: PickedGif;
    readonly community?: PostCommunity;
    readonly styles?: ReadonlyArray<TextStyle>;
    readonly paced?: boolean;
  }) {
    yield* requireEnabled.pipe(Effect.mapError(fail("sessionPost")));
    if (input.paced === true) {
      const refused = yield* humanPace;
      if (refused !== null)
        return yield* new ComposeError({ operation: "sessionPost", detail: refused });
    }
    const result = yield* desktop.request({
      type: "sessionPost",
      text: input.text,
      mediaPaths: input.mediaPaths,
      ...(input.alts === undefined ? {} : { alts: input.alts }),
      ...(input.replyToPostId === undefined ? {} : { replyToPostId: input.replyToPostId }),
      ...(input.replySettings === undefined || input.replySettings === "everyone"
        ? {}
        : { replySettings: input.replySettings }),
      ...(input.poll === undefined ? {} : { poll: input.poll }),
      ...(input.gif === undefined ? {} : { gif: input.gif }),
      ...(input.community === undefined ? {} : { community: input.community }),
      ...(input.styles === undefined ? {} : { styles: input.styles }),
    });
    return { postId: result.postId };
  });

  const edit = Effect.fn("SessionPosting.edit")(
    function* (input: PostEdit) {
      yield* requireEnabled;
      const refused = yield* humanPace;
      if (refused !== null)
        return yield* new ComposeError({ operation: "sessionEditPost", detail: refused });
      // The desktop enforces it itself: an edit read late, behind another command, never starts.
      const deadline = (yield* Clock.currentTimeMillis) + DESKTOP_COMMAND_LIMIT_MS.sessionEditPost;
      return yield* desktop
        .request({
          type: "sessionEditPost",
          postId: input.postId,
          text: input.text,
          deadline,
          ...(input.styles === undefined || input.styles.length === 0
            ? {}
            : { styles: input.styles }),
        })
        .pipe(
          Effect.map(({ postId }): { readonly postId: string | null } => ({ postId })),
          // Past X's Update with no answer seen, X may have saved it: no error, which would invite
          // a second edit, but no id either.
          Effect.catchTags({
            DesktopUnavailableError: (e) =>
              notAttempted(e) ? Effect.fail(e) : Effect.succeed({ postId: null }),
          }),
        );
    },
    Effect.mapError(fail("sessionEditPost")),
  );

  // Shares the pace with posts: to X, a like and a reply are both one person clicking.
  const like = Effect.fn("SessionPosting.like")(function* (postId: string) {
    yield* requireEnabled.pipe(Effect.mapError(fail("sessionLike")));
    const refused = yield* humanPace;
    if (refused !== null)
      return yield* new ComposeError({ operation: "sessionLike", detail: refused });
    yield* desktop.request({ type: "sessionLike", postId });
  });

  const dm = Effect.fn("SessionPosting.dm")(function* (userId: string, text: string) {
    yield* requireEnabled.pipe(Effect.mapError(fail("sessionDm")));
    const refused = yield* humanPace;
    if (refused !== null)
      return yield* new ComposeError({ operation: "sessionDm", detail: refused });
    yield* desktop.request({ type: "sessionDm", userId, text });
  });

  const article = Effect.fn("SessionPosting.article")(function* (input: {
    readonly title: string;
    readonly parts: ReadonlyArray<ArticlePart>;
    readonly coverPath?: string;
    readonly replySettings: ReplySettings;
    readonly caption?: string;
  }) {
    yield* requireEnabled.pipe(Effect.mapError(fail("sessionArticle")));
    const refused = yield* humanPace;
    if (refused !== null)
      return yield* new ComposeError({ operation: "sessionArticle", detail: refused });
    const { postId } = yield* desktop.request({
      type: "sessionArticle",
      title: input.title,
      parts: input.parts,
      ...(input.coverPath === undefined ? {} : { coverPath: input.coverPath }),
      ...(input.replySettings === "everyone" ? {} : { replySettings: input.replySettings }),
      ...(input.caption === undefined || input.caption.trim() === ""
        ? {}
        : { caption: input.caption }),
    });
    return { postId };
  });

  const navigate = Effect.fn("SessionPosting.navigate")(
    function* (url: string) {
      yield* requireEnabled;
      yield* desktop.request({ type: "sessionNavigate", url });
    },
    Effect.mapError(fail("sessionNavigate")),
  );

  return SessionPosting.of({ post, edit, like, dm, article, navigate });
});

export const layer = Layer.effect(SessionPosting, make);
