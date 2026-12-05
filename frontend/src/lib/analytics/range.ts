import type { TimeseriesInterval } from "@/lib/types";

export type Range = "24h" | "7d" | "30d";

const VALID_RANGES: ReadonlySet<Range> = new Set<Range>(["24h", "7d", "30d"]);

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

export interface AnalyticsRangeParams {
  from: string;
  to: string;
  interval: TimeseriesInterval;
}

/** Parse untrusted URL/string input into a supported dashboard range, defaulting to "24h". */
export function parseRange(raw: string | null | undefined): Range {
  if (raw && VALID_RANGES.has(raw as Range)) {
    return raw as Range;
  }
  return "24h";
}

/**
 * Compute UTC half-open [from, to) timestamps and timeseries bucket interval for a range.
 * Floors `to` to the start of the current UTC minute so boundary timestamps are deterministic.
 */
export function rangeToParams(range: Range, now: Date = new Date()): AnalyticsRangeParams {
  const toMs = Math.floor(now.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE;
  const spanMs =
    range === "24h" ? 24 * MS_PER_HOUR : range === "7d" ? 7 * MS_PER_DAY : 30 * MS_PER_DAY;
  const fromMs = toMs - spanMs;
  const interval: TimeseriesInterval = range === "30d" ? "day" : "hour";

  return {
    from: new Date(fromMs).toISOString(),
    to: new Date(toMs).toISOString(),
    interval,
  };
}

/** Identify deterministic demo workspaces by their mandatory `demo-` slug prefix. */
export function isDemoWorkspace(slug: string | null | undefined): boolean {
  return typeof slug === "string" && slug.startsWith("demo-");
}
