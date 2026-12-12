/** The colours a microphone can have, wired or phone. */
export const MIC_COLORS = ["sky", "red", "blue", "green", "pink", "purple", "yellow", "orange"] as const;

export type ColorShade = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950;

export function getColorVar(color: string, shade: ColorShade) {
  return `var(--color-${color}-${shade})`;
}
