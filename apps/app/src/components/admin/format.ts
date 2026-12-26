import { locale } from "~/lib/i18n";

export const CARD = "rounded-[14px] bg-white/7 p-4";
export const CARD_TITLE = "text-lg font-bold";

export const formatNumber = (value: number) => value.toLocaleString(locale());

export const formatPercent = (value: number) =>
  // Close to all or nothing, a whole percent is too coarse.
  value.toLocaleString(locale(), { style: "percent", maximumFractionDigits: value > 0.99 || value < 0.1 ? 1 : 0 });

/** Days are UTC dates without a time. */
export const formatDay = (day: string | Date, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) =>
  new Date(day).toLocaleDateString(locale(), { ...options, timeZone: "UTC" });
