import type { JSX } from "@solidjs/web";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/solid/menu";

import { cn } from "~/lib/cn";

interface DropdownMenuProps {
  children: JSX.Element;
  trigger: JSX.Element;
}

function DropdownMenuRoot(props: DropdownMenuProps) {
  return (
    // A sheet from the bottom on phones, a popover under the trigger elsewhere.
    <Menu modal={false} presentation="auto">
      {props.trigger}
      <MenuContent
        side="bottom"
        align="end"
        sideOffset={8}
        class={cn(
          "min-w-44 rounded-[14px] surface-raised p-1.5 text-white focus:outline-none",
          "data-[presentation=popover]:origin-(--transform-origin) data-[presentation=popover]:transition-[opacity,scale] data-[presentation=popover]:duration-150",
          "data-[presentation=popover]:data-ending-style:scale-95 data-[presentation=popover]:data-ending-style:opacity-0",
          "data-[presentation=popover]:data-starting-style:scale-95 data-[presentation=popover]:data-starting-style:opacity-0",
          "data-[presentation=sheet]:w-full data-[presentation=sheet]:rounded-t-[24px] data-[presentation=sheet]:rounded-b-none data-[presentation=sheet]:p-3 data-[presentation=sheet]:pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        )}
      >
        {props.children}
      </MenuContent>
    </Menu>
  );
}

interface DropdownMenuItemProps {
  children: JSX.Element;
  onSelect?: () => unknown;
  class?: string;
}

function DropdownMenuItem(props: DropdownMenuItemProps) {
  return (
    <MenuItem
      class={cn(
        "flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2.5 font-semibold transition-colors outline-none in-data-[presentation=sheet]:min-h-12 in-data-[presentation=sheet]:text-lg data-highlighted:bg-white/10",
        props.class,
      )}
      // Not returning the handler's Promise: ui-sdk would keep the menu open (pending) until it settles, also
      // behind a confirm dialog the handler opens.
      onSelect={() => void props.onSelect?.()}
    >
      {props.children}
    </MenuItem>
  );
}

const DropdownMenu = Object.assign(DropdownMenuRoot, {
  Trigger: MenuTrigger,
  Item: DropdownMenuItem,
});

export default DropdownMenu;
