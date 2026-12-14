import { createCn } from "cn/config";

/**
 * `cn` (clsx + tailwind-merge) that knows our own utilities from styles.css. Unknown `text-*` and `bg-*` classes
 * read as colours, so without this `text-display` or `bg-stripes` would replace the real colour in the same call.
 */
export const cn = createCn({
  extend: {
    classGroups: {
      "text-display": ["text-display"],
      "bg-pattern": ["bg-halftone", "bg-stripes"],
    },
  },
});

/** What `cn` takes: a string, a `{ class: condition }` object, or an array of those. */
export type ClassValue = Parameters<typeof cn>[number];
