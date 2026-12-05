import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useState } from "react";

import { savedSearchesAtom, setSearchSavedAtom } from "../../state/search";
import { Button } from "../ui/button";
import { toastAtom } from "../ui/toast";

export function SaveSearch({ query }: { readonly query: string }) {
  const result = useAtomValue(savedSearchesAtom);
  const refresh = useAtomRefresh(savedSearchesAtom);
  const setSaved = useAtomSet(setSearchSavedAtom, { mode: "promise" });
  const toast = useAtomSet(toastAtom);
  const [pending, setPending] = useState(false);
  const searches = AsyncResult.getOrElse(result, () => null);
  const saved = searches?.queries.includes(query) ?? false;
  const failed = result._tag === "Failure";

  const toggle = async () => {
    if (failed) return refresh();
    if (searches === null) return;
    setPending(true);
    try {
      await setSaved({ accountId: searches.accountId, query, saved: !saved });
      refresh();
    } catch {
      toast({ text: saved ? "Could not unsave search" : "Could not save search" });
    } finally {
      setPending(false);
    }
  };

  return (
    <Button
      className="no-drag"
      size="sm"
      variant="ghost"
      disabled={pending || result.waiting || (!failed && searches === null)}
      onClick={() => void toggle()}
    >
      {failed ? "Retry saved searches" : saved ? "Unsave search" : "Save search"}
    </Button>
  );
}
