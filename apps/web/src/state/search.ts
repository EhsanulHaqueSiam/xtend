import { Search_METHODS, type SavedSearchInput } from "@xtend/contracts";
import * as Effect from "effect/Effect";

import { clientRuntime, XtendClient } from "../rpc/client";

export const savedSearchesAtom = clientRuntime.atom(
  Effect.gen(function* () {
    const client = yield* XtendClient;
    return yield* client[Search_METHODS.list]({});
  }),
);

export const setSearchSavedAtom = clientRuntime.fn<
  SavedSearchInput & { readonly saved: boolean }
>()(
  Effect.fnUntraced(function* ({ saved, ...input }) {
    const client = yield* XtendClient;
    return yield* client[saved ? Search_METHODS.save : Search_METHODS.unsave](input);
  }),
);
