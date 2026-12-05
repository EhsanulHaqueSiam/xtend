import { useNavigate } from "@tanstack/react-router";
import type { EngineList } from "@xtend/contracts";
import { Lock } from "lucide-react";

import { fmt } from "../analyze/ui";
import { ListPinButton } from "./ListButtons";
import { Avatar } from "./XPostView";

/** One List as X's Lists page shows it: banner, name, owner, members, and on Your Lists X's Pin. */
export function ListRow({
  list,
  handle,
}: {
  readonly list: EngineList;
  readonly handle: string | null;
}) {
  const navigate = useNavigate();
  return (
    <div className="flex items-center transition-colors duration-150 hover:bg-white/[0.03]">
      <button
        type="button"
        data-x="list-row"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-3 text-left"
        onClick={() => void navigate({ to: "/lists/$id", params: { id: list.listId } })}
      >
        {list.bannerUrl === null ? (
          <span className="size-12 shrink-0 rounded-xl bg-[#333639]" />
        ) : (
          <img
            src={list.bannerUrl}
            alt=""
            loading="lazy"
            className="size-12 shrink-0 rounded-xl object-cover"
          />
        )}
        <span className="min-w-0 flex-1 text-[15px] leading-5">
          <span className="flex items-center gap-1">
            <b className="truncate font-bold">{list.name}</b>
            {list.isPrivate ? <Lock className="size-3.5 shrink-0" /> : null}
            {list.members === null ? null : (
              <span className="shrink-0 text-[13px] text-[#71767b]">
                · {fmt(list.members)} members
              </span>
            )}
          </span>
          <span className="flex items-center gap-1.5 text-[13px] text-[#71767b]">
            {list.owner === null ? null : <Avatar url={list.owner.avatarUrl} size={16} />}
            <span className="truncate">
              {list.followers === null
                ? (list.owner?.name ?? "")
                : `${fmt(list.followers)} followers${list.owner === null ? "" : ` · by ${list.owner.name}`}`}
            </span>
          </span>
        </span>
      </button>
      {list.button === "pin" && handle !== null ? (
        <ListPinButton list={list} handle={handle} />
      ) : null}
    </div>
  );
}
