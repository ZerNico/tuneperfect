import type { client } from "./orpc";

export type Overview = Awaited<ReturnType<typeof client.admin.overview.call>>;
export type GameUsage = Overview["usage"];
export type Metric = keyof Overview["trends"];
