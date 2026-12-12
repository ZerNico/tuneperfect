import * as v from "valibot";

import type { LocalUser } from "~/lib/types";

import { createPersistentStore } from "../lib/utils/store";

const difficultySchema = v.picklist(["easy", "medium", "hard"]);

const localStoreSchema1_1_0 = v.object({
  version: v.literal("1.1.0"),
  players: v.array(
    v.object({
      id: v.string(),
      username: v.string(),
      image: v.optional(v.string()),
      type: v.literal("local"),
    }),
  ),
  scores: v.record(
    v.string(), // userId
    v.record(
      v.string(), // songHash
      v.record(difficultySchema, v.optional(v.number())), // difficulty -> score
    ),
  ),
  playedSongs: v.optional(
    v.record(
      v.string(), // songHash
      v.number(), // last played timestamp (ms since epoch)
    ),
    {},
  ),
});

// Migration schema from v1.0.0 to v1.1.0
const localStoreSchema1_0_0 = v.pipe(
  v.object({
    version: v.literal("1.0.0"),
    players: v.array(
      v.object({
        id: v.string(),
        username: v.string(),
        type: v.literal("local"),
      }),
    ),
    scores: v.record(v.string(), v.record(v.string(), v.number())),
  }),
  v.transform((data): v.InferInput<typeof localStoreSchema1_1_0> => ({
    version: "1.1.0",
    players: data.players,
    playedSongs: {},
    scores: Object.fromEntries(
      Object.entries(data.scores).map(([userId, userScores]) => [
        userId,
        Object.fromEntries(Object.entries(userScores).map(([songHash, score]) => [songHash, { easy: score }])),
      ]),
    ),
  })),
  localStoreSchema1_1_0,
);

const localStoreSchema = v.union([localStoreSchema1_0_0, localStoreSchema1_1_0]);

export type LocalStore = v.InferOutput<typeof localStoreSchema>;
export type Difficulty = v.InferOutput<typeof difficultySchema>;

const defaultLocalSettings: LocalStore = {
  version: "1.1.0",
  players: [],
  scores: {},
  playedSongs: {},
};

const localStoreInstance = createPersistentStore({
  filename: "local.json",
  schema: localStoreSchema,
  defaults: defaultLocalSettings,
});

/** The local players and scores (a reactive store). */
export const localSettings = () => localStoreInstance.state;
/** Replaces the whole local store. */
export const setLocalSettings = localStoreInstance.replace;
/** @deprecated Path setter, use the `localStore` methods instead. */
export const updateLocalSettings = localStoreInstance.update;
export const initializeLocalSettings = localStoreInstance.initialize;

function createLocalStore() {
  const state = localStoreInstance.state;
  const setState = localStoreInstance.setState;

  const addPlayer = (username: string) => {
    const newPlayer: LocalUser = {
      id: crypto.randomUUID(),
      username: username.trim(),
      type: "local",
    };

    setState((draft) => {
      draft.players.push(newPlayer);
    });
    return newPlayer;
  };

  const updatePlayer = (id: string, updates: Partial<Pick<LocalUser, "username" | "image">>) => {
    setState((draft) => {
      const player = draft.players.find((player) => player.id === id);
      if (player) Object.assign(player, updates);
    });
  };

  const deletePlayer = (id: string) => {
    setState((draft) => {
      const index = draft.players.findIndex((player) => player.id === id);
      if (index !== -1) draft.players.splice(index, 1);
      delete draft.scores[id];
    });
  };

  const getPlayer = (id: string) => {
    return state.players.find((player) => player.id === id) || null;
  };

  /** Keeps the best score per player, song and difficulty. */
  const addScore = (userId: string, songHash: string, difficulty: Difficulty, score: number) => {
    setState((draft) => {
      const userScores = (draft.scores[userId] ??= {});
      const songScores = (userScores[songHash] ??= {});
      if (score > (songScores[difficulty] ?? 0)) songScores[difficulty] = score;
    });
  };

  const getScore = (userId: string, songHash: string, difficulty: Difficulty) => {
    return state.scores[userId]?.[songHash]?.[difficulty];
  };

  const markSongPlayed = (songHash: string) => {
    setState((draft) => {
      draft.playedSongs[songHash] = Date.now();
    });
  };

  const isSongPlayed = (songHash: string) => {
    return state.playedSongs[songHash] !== undefined;
  };

  const getScoresForSong = (songHash: string, difficulty: Difficulty) => {
    const result: { user: LocalUser; score: number }[] = [];

    for (const [userId, userScores] of Object.entries(state.scores)) {
      const score = userScores[songHash]?.[difficulty];
      if (score !== undefined) {
        const user = getPlayer(userId);
        if (user) {
          result.push({ user, score });
        }
      }
    }

    return result;
  };

  return {
    players: () => state.players,
    addPlayer,
    updatePlayer,
    deletePlayer,
    getPlayer,
    addScore,
    getScore,
    getScoresForSong,
    markSongPlayed,
    isSongPlayed,
  };
}

export const localStore = createLocalStore();
