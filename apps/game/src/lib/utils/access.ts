import type { Accessor } from "solid-js";

/** A value, or an accessor for one (what `@solid-primitives/utils` called `MaybeAccessor`). */
export type MaybeAccessor<T> = T | Accessor<T>;

/** Reads a `MaybeAccessor`. Call it where the read should track (JSX, a memo, an effect's first function). */
export const access = <T>(value: MaybeAccessor<T>): T =>
  typeof value === "function" ? (value as Accessor<T>)() : value;
