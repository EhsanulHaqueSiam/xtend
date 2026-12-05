import { useAtomValue } from "@effect/atom-react";
import {
  type Draft,
  type DraftBlock,
  type DraftMedia,
  mediaCostUsd,
  postCostUsd,
  type RateCard,
} from "@xtend/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { fmtWhen } from "../../lib/time";
import { composeQuoteAtom } from "../../state/compose";
import { useRates } from "../../state/costs";
import { useSessionLane } from "../../state/settings";

export { fmtWhen };

export const draftTitle = (d: Draft) =>
  (d.kind === "article" ? d.title : (d.blocks[0]?.text ?? "")).split("\n")[0]?.trim() || "Untitled";

/**
 * What each post of a thread costs at treg's rates. A quoted link rides on the first post at
 * the link price, and the API uploads a post's media at its own; a post with formatting goes
 * through the x.com session, which treg does not bill.
 */
export const postCosts = (
  rates: RateCard,
  blocks: ReadonlyArray<DraftBlock>,
  media: ReadonlyArray<Pick<DraftMedia, "blockIndex" | "kind" | "alt">>,
  quoteUrl: string | null,
  /** A clicked post goes through the user's session (free), media, poll and reply setting too, as Publisher sends it. */
  sessionClick = false,
) =>
  blocks.map((b, i) =>
    sessionClick || (b.styles?.length ?? 0) > 0
      ? 0
      : media
          .filter((m) => m.blockIndex === i)
          .reduce(
            (sum, m) => sum + mediaCostUsd(rates, m),
            postCostUsd(rates, i === 0 && quoteUrl !== null ? `${b.text} ${quoteUrl}` : b.text),
          ),
  );

export const sumUsd = (costs: ReadonlyArray<number>) => costs.reduce((a, b) => a + b, 0);

/**
 * A saved draft's price to post, or null until the rate card arrives. Articles are two requests,
 * plus the cover's upload.
 * Only a clicked Post now sends text through the session; a post published at its slot is
 * unattended and goes through the API, so it is priced as paid.
 */
export function useDraftCost(clicked = false) {
  const rates = useRates();
  const quote = AsyncResult.getOrElse(useAtomValue(composeQuoteAtom), () => null);
  const lane = useSessionLane();
  return (d: Draft): number | null =>
    d.kind === "article"
      ? quote === null || rates === null
        ? null
        : d.media
            .filter((m) => m.blockIndex === 0 && m.kind === "image")
            .slice(0, 1)
            .reduce((sum, m) => sum + mediaCostUsd(rates, m), quote.articleUsd * 2)
      : rates === null
        ? null
        : sumUsd(postCosts(rates, d.blocks, d.media, d.quoteUrl, clicked && lane));
}
