import { Check, ChevronDown } from "lucide-react";

import { Menu, MenuItem } from "../ui/menu";

/** X's sort arrow beside an open tab (`XTabs`' `menu`): its orders in X's words, a check on the one shown. */
export function SortMenu<Sort extends string>({
  label,
  sorts,
  value,
  onPick,
}: {
  readonly label: string;
  readonly sorts: ReadonlyArray<Sort>;
  readonly value: Sort;
  readonly onPick: (sort: Sort) => void;
}) {
  return (
    <Menu
      label={label}
      trigger={
        <button
          type="button"
          aria-label={label}
          className="flex cursor-pointer items-center rounded-full text-foreground hover:bg-white/[0.06]"
        >
          <ChevronDown className="size-4" />
        </button>
      }
    >
      {sorts.map((sort) => (
        <MenuItem
          key={sort}
          onClick={() => {
            if (sort !== value) onPick(sort);
          }}
        >
          {sort}
          {sort === value ? <Check className="ml-auto size-4 text-foreground" /> : null}
        </MenuItem>
      ))}
    </Menu>
  );
}
