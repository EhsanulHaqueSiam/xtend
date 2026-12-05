import { useAtomValue } from "@effect/atom-react";

import { engineAtom, historySurface } from "../../state/engine";
import { useOpenPost } from "./Timeline";
import { XPostView } from "./XPostView";
import { XRows } from "./XRows";

/**
 * An edited post's versions, newest first, once X answered its Edit History page. The order is
 * the post's own edit chain: the store puts a post's newest version in place of its earlier ones,
 * so a list of them would fold into one.
 */
export function EditHistory({
  postId,
  onReopen,
}: {
  readonly postId: string;
  readonly onReopen: () => void;
}) {
  const engine = useAtomValue(engineAtom);
  const openPost = useOpenPost();
  const answered = engine.cursors[historySurface(postId)] !== undefined;
  const edits = engine.posts.get(postId)?.edits ?? [];
  const versions = answered
    ? (edits.length > 0 ? edits : [postId]).toReversed().flatMap((v) => engine.posts.get(v) ?? [])
    : [];
  return (
    <XRows
      waitKey={historySurface(postId)}
      paged={false}
      onReopen={onReopen}
      items={versions}
      rowKey={(p) => p.postId}
      empty={answered ? "Nothing to see here yet." : "Loading history"}
      row={(p) => (
        <XPostView
          post={p}
          quoted={p.quotedId === null ? undefined : engine.posts.get(p.quotedId)}
          onOpen={openPost}
        />
      )}
    />
  );
}
