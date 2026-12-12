// unplugin-icons' own types (`unplugin-icons/types/solid`) import `solid-js` from the root node_modules, which holds
// Solid 2 for the app and web. These resolve the game's Solid 1 copy instead.
declare module "~icons/*" {
  import type { ComponentProps, JSX } from "solid-js";

  const component: (props: ComponentProps<"svg">) => JSX.Element;
  export default component;
}
