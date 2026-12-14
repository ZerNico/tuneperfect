import { createCn } from "cn/config";

/**
 * `cn` (clsx + tailwind-merge) that knows our own utilities from styles.css. Unknown `text-*` classes read as text
 * colours, so without this `text-box-cap` would replace the real colour in the same call.
 */
export const cn = createCn({ extend: { classGroups: { "text-box": ["text-box-cap"] } } });
