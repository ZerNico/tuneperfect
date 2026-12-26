import {
  GAME_ERROR_CODES,
  type GameCounts,
  type GameErrorReport,
  isCount,
  MAX_COUNT,
  MAX_COUNTS,
  MAX_FILE,
  MAX_FRAMES,
  MAX_FUNCTION,
  MAX_MESSAGE,
  MAX_NAME,
  SYSTEMS,
} from "@tuneperfect/telemetry";
import * as v from "valibot";

const text = (max: number) => v.pipe(v.string(), v.maxLength(max));

export const GameErrorSchema = v.object({
  code: v.picklist(GAME_ERROR_CODES),
  name: v.pipe(text(MAX_NAME), v.nonEmpty()),
  message: text(MAX_MESSAGE),
  frames: v.pipe(
    v.array(
      v.object({
        name: text(MAX_FUNCTION),
        file: text(MAX_FILE),
        line: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10_000_000)),
      }),
    ),
    v.maxLength(MAX_FRAMES),
  ),
  version: text(30),
  system: v.picklist(SYSTEMS),
}) satisfies v.GenericSchema<GameErrorReport>;

export const GameCountsSchema = v.object({
  version: text(30),
  counts: v.pipe(
    v.array(
      v.pipe(
        v.object({
          event: text(40),
          value: text(40),
          count: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_COUNT)),
        }),
        v.check(({ event, value }) => isCount(event, value), "Unknown count"),
      ),
    ),
    v.nonEmpty(),
    v.maxLength(MAX_COUNTS),
  ),
}) satisfies v.GenericSchema<GameCounts>;

const day = v.pipe(v.string(), v.isoDate());

export const OverviewSchema = v.pipe(
  v.object({ from: day, to: day }),
  v.check(({ from, to }) => from <= to, "Ends before it starts"),
  v.check(({ from, to }) => Date.parse(to) - Date.parse(from) < 731 * 24 * 60 * 60 * 1000, "Two years at most"),
);

export const ErrorStatusSchema = v.picklist(["open", "fixed", "ignored"]);
export type ErrorStatus = v.InferOutput<typeof ErrorStatusSchema>;
