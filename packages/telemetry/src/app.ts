import type { ErrorDescription, ReportFrame } from ".";

/** Where in the phone app something went wrong. */
export const APP_ERROR_CODES = ["window.error", "screen.failed", "microphone.start"] as const;
export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export const APP_SYSTEMS = ["ios", "android", "other"] as const;

/** The phone app is minified: with the column, the API finds the original line in the deployed source maps. */
export interface BundledFrame extends ReportFrame {
  column: number;
}

/** What the phone app sends to the API's `telemetry.reportAppError`. */
export interface AppErrorReport extends Omit<ErrorDescription, "frames"> {
  code: AppErrorCode;
  frames: BundledFrame[];
  system: (typeof APP_SYSTEMS)[number];
}
