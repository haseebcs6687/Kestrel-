import { rangeToParams, type Range } from "@/lib/analytics/range";
import type { UsageEventRead } from "@/lib/types";

export type UsageDateRangeFilter = "all" | Range;

export const USAGE_DATE_RANGE_OPTIONS: Array<{ value: UsageDateRangeFilter; label: string }> = [
  { value: "all", label: "All time" },
  { value: "24h", label: "24h" },
  { value: "7d", label: "7d" },
  { value: "30d", label: "30d" },
];

export function parseUsageDateRange(raw: string | null | undefined): UsageDateRangeFilter {
  if (raw === "24h" || raw === "7d" || raw === "30d") {
    return raw;
  }
  return "all";
}

/**
 * Narrow fetched usage events by UTC `occurred_at` window on the client because
 * `GET /api/v1/usage/events` accepts status/provider/model/app_name/limit/offset only.
 */
export function filterUsageEventsByDateRange(
  events: UsageEventRead[],
  dateRange: UsageDateRangeFilter,
  now: Date = new Date(),
): UsageEventRead[] {
  if (dateRange === "all") {
    return events;
  }
  const { from } = rangeToParams(dateRange, now);
  const fromMs = Date.parse(from);
  const nowMs = now.getTime();
  return events.filter((event) => {
    const occurredMs = Date.parse(event.occurred_at);
    return Number.isFinite(occurredMs) && occurredMs >= fromMs && occurredMs <= nowMs;
  });
}
