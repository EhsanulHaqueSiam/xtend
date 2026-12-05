import { Search_METHODS, SearchRpcGroup } from "@xtend/contracts";
import * as Effect from "effect/Effect";

import * as SavedSearchStore from "./SavedSearchStore.ts";

export const layer = SavedSearchStore.layer;

export const layerHandlers = SearchRpcGroup.toLayer(
  Effect.gen(function* () {
    const searches = yield* SavedSearchStore.SavedSearchStore;
    return SearchRpcGroup.of({
      [Search_METHODS.list]: () => searches.list,
      [Search_METHODS.save]: (input) => searches.save(input),
      [Search_METHODS.unsave]: (input) => searches.unsave(input),
    });
  }),
);
