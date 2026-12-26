import {
  GAME_ERROR_CODES,
  type GameErrorReport,
  MAX_FILE,
  MAX_FRAMES,
  MAX_FUNCTION,
  MAX_MESSAGE,
  MAX_NAME,
  SYSTEMS,
} from "@tuneperfect/error-report";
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

export const ErrorStatusSchema = v.picklist(["open", "fixed", "ignored"]);
export type ErrorStatus = v.InferOutput<typeof ErrorStatusSchema>;
