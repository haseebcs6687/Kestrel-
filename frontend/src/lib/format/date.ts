import type { TimeseriesInterval } from "@/lib/types";

function toDate(value: Date | number | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

const UTC_MONTH_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
});

/** Format a UTC timestamp as "YYYY-MM-DD HH:MM:SS UTC". */
export function formatUtcDateTime(value: Date | number | string): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())} UTC`;
}

/** Format a UTC timestamp as "HH:MM:SS UTC". */
export function formatUtcTime(value: Date | number | string): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return "—";
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())} UTC`;
}

/** Format a UTC timestamp as "HH:MM UTC" (used for aria-live announcements). */
export function formatUtcShortTime(value: Date | number | string): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return "—";
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
}

/** Format chart category label in UTC for hourly or daily timeseries buckets. */
export function formatUtcBucketLabel(
  iso: string,
  interval: TimeseriesInterval,
  includeDate = false,
): string {
  const d = toDate(iso);
  if (Number.isNaN(d.getTime())) return iso;
  if (interval === "hour") {
    const timePart = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
    return includeDate ? `${UTC_MONTH_FORMATTER.format(d)} ${timePart}` : timePart;
  }
  return UTC_MONTH_FORMATTER.format(d);
}
