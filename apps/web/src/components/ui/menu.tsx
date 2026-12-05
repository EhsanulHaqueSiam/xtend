import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import type { ReactElement, ReactNode } from "react";

import { cn } from "../../lib/utils";
import { popupClass } from "./popover";

/** A list of choices under its trigger, built from `MenuItem`s. `trigger` is the button element. */
export function Menu({
  trigger,
  label,
  align = "start",
  onOpenChange,
  finalFocus,
  children,
}: {
  readonly trigger: ReactElement;
  /** For a list read when it opens. */
  readonly onOpenChange?: (open: boolean) => void;
  /** What the list offers, read first by screen readers. */
  readonly label?: string;
  readonly align?: MenuPrimitive.Positioner.Props["align"];
  /** Where focus goes once the list closes; the trigger by default. */
  readonly finalFocus?: MenuPrimitive.Popup.Props["finalFocus"];
  readonly children: ReactNode;
}) {
  return (
    <MenuPrimitive.Root {...(onOpenChange === undefined ? {} : { onOpenChange })}>
      <MenuPrimitive.Trigger render={trigger} />
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner side="bottom" align={align} sideOffset={4} className="z-50">
          <MenuPrimitive.Popup
            {...(finalFocus === undefined ? {} : { finalFocus })}
            aria-label={label}
            className={cn(popupClass, "max-h-80 min-w-44 max-w-80 overflow-y-auto p-1")}
          >
            {children}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}

export function MenuItem({
  onClick,
  disabled = false,
  children,
}: {
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <MenuPrimitive.Item
      className="flex cursor-pointer items-center gap-2 rounded-[calc(var(--radius)-4px)] px-2 py-1.5 text-[13px] text-muted-foreground outline-hidden select-none data-disabled:cursor-default data-disabled:opacity-50 data-highlighted:bg-white/7 data-highlighted:text-foreground"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </MenuPrimitive.Item>
  );
}
