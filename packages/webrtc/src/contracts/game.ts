import type { ContractRouterClient, InferContractRouterOutputs } from "@orpc/contract";
import { oc } from "@orpc/contract";
import * as v from "valibot";

import { libraryContract } from "./library";
import { micContract } from "./mic";
import { queueContract } from "./queue";
import { remoteContract } from "./remote";

export * from "./library";
export * from "./queue";

export * from "./mic";
export * from "./remote";

/** Games listing this in `ping` also serve their calls on the `game-control` channel (see `WEBRTC_CONFIG.channels`). */
export const CONTROL_CHANNEL_FEATURE = "control-channel";

export const SongSummarySchema = v.object({
  hash: v.string(),
  title: v.string(),
  artist: v.string(),
  // Optional so the app keeps working with game versions that don't send them yet.
  year: v.optional(v.nullable(v.number())),
  /** When the song was added to the library (ms since epoch), for "newest first". */
  addedAt: v.optional(v.nullable(v.number())),
});

export type SongSummary = v.InferOutput<typeof SongSummarySchema>;

export const listSongsContract = oc.output(v.array(SongSummarySchema));

/** A small JPEG thumbnail of a song's cover as a data URL, or null if it has none. */
export const songCoverContract = oc
  .input(v.object({ hash: v.pipe(v.string(), v.maxLength(64)) }))
  .output(v.object({ dataUrl: v.nullable(v.string()) }));

export const pingContract = oc.output(
  v.object({
    timestamp: v.number(),
    /**
     * Changes whenever the game's song library does, so phones only fetch the song list again when
     * it changed. Optional: older games don't send it.
     */
    libraryVersion: v.optional(v.string()),
    /** What else this game answers, e.g. `REMOTE_FEATURE`. Optional: older games don't send it. */
    features: v.optional(v.array(v.string())),
  }),
);

export const gameContract = {
  ping: pingContract,
  songs: {
    list: listSongsContract,
    cover: songCoverContract,
  },
  /** Only games listing `REMOTE_FEATURE` in `ping` answer these. */
  remote: remoteContract,
  /** Only games listing `PHONE_MIC_FEATURE` in `ping` answer these. */
  mic: micContract,
  /** Only games listing `QUEUE_FEATURE` in `ping` answer these. */
  queue: queueContract,
  /** Only games listing `LIBRARY_FEATURE` in `ping` answer these. */
  library: libraryContract,
};

export type GameContract = typeof gameContract;
export type GameOutputs = InferContractRouterOutputs<GameContract>;
export type GameClient = ContractRouterClient<GameContract>;
