import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

const SavedSearchInput = Schema.Struct({
  query: Schema.Trim.check(Schema.isNonEmpty()),
  // A click belongs to the account that showed the list, even if the active account changes.
  accountId: Schema.optional(Schema.Int),
});
export type SavedSearchInput = typeof SavedSearchInput.Type;

const SavedSearchList = Schema.Struct({
  accountId: Schema.Int,
  queries: Schema.Array(Schema.String),
});
export type SavedSearchList = typeof SavedSearchList.Type;

export class SavedSearchError extends Schema.TaggedError<SavedSearchError>()("SavedSearchError", {
  operation: Schema.Literals(["list", "save", "unsave"]),
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Saved searches failed during ${this.operation}.`;
  }
}

export const Search_METHODS = {
  list: "search.savedList",
  save: "search.save",
  unsave: "search.unsave",
} as const;

export const SearchRpcGroup = RpcGroup.make(
  Rpc.make(Search_METHODS.list, {
    payload: Schema.Struct({}),
    success: SavedSearchList,
    error: SavedSearchError,
  }),
  Rpc.make(Search_METHODS.save, {
    payload: SavedSearchInput,
    success: Schema.Void,
    error: SavedSearchError,
  }),
  Rpc.make(Search_METHODS.unsave, {
    payload: SavedSearchInput,
    success: Schema.Void,
    error: SavedSearchError,
  }),
);
