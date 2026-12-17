import { useQuery } from "@tanstack/react-query";
import type { Range } from "@/lib/analytics/range";
import { ApiError } from "@/lib/api/errors";
import {
  getBreakdown,
  getCostAnomalies,
  getLatencyDistribution,
  getSummary,
  getTimeseries,
  getUsageEvents,
  type GetUsageEventsOptions,
} from "@/lib/api/analytics/client";
import type { BreakdownBy, BreakdownSort } from "@/lib/types";

export const ANALYTICS_STALE_TIME_MS = 30_000;
export const ANALYTICS_REFETCH_INTERVAL_MS = 60_000;
export const HAS_ANY_EVENTS_STALE_TIME_MS = 300_000;

export function shouldRetryAnalyticsQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.kind === "contract") return false;
    if (
      error.kind === "http" &&
      error.status !== null &&
      error.status >= 400 &&
      error.status < 500
    ) {
      return false;
    }
  }
  return failureCount < 1;
}

export const ANALYTICS_QUERY_DEFAULTS = {
  staleTime: ANALYTICS_STALE_TIME_MS,
  refetchInterval: ANALYTICS_REFETCH_INTERVAL_MS,
  refetchIntervalInBackground: false as const,
  refetchOnWindowFocus: true as const,
  retry: shouldRetryAnalyticsQuery,
};

export const analyticsQueryKeys = {
  summary: (range: Range) => ["analytics", "summary", range] as const,
  timeseries: (range: Range) => ["analytics", "timeseries", range] as const,
  breakdown: (range: Range, by: BreakdownBy, sort: BreakdownSort, limit: number) =>
    ["analytics", "breakdown", range, by, sort, limit] as const,
  latencyDistribution: (range: Range) => ["analytics", "latency-distribution", range] as const,
  costAnomalies: (range: Range) => ["analytics", "cost-anomalies", range] as const,
  recentEvents: (limit: number, status?: "success" | "error") =>
    ["usage", "events", { limit, status: status ?? "all" }] as const,
  usageEvents: (options: Omit<GetUsageEventsOptions, "signal">) =>
    [
      "usage",
      "events",
      "feed",
      {
        limit: options.limit ?? 25,
        offset: options.offset ?? 0,
        status: options.status ?? "all",
        provider: options.provider?.trim() || null,
        model: options.model?.trim() || null,
        appName: options.appName?.trim() || null,
      },
    ] as const,
  hasAnyEvents: () => ["usage", "hasAnyEvents"] as const,
};

export function useAnalyticsSummary(range: Range, enabled = true) {
  return useQuery({
    queryKey: analyticsQueryKeys.summary(range),
    queryFn: ({ signal }) => getSummary(range, signal),
    enabled,
    ...ANALYTICS_QUERY_DEFAULTS,
  });
}

export function useAnalyticsTimeseries(range: Range, enabled = true) {
  return useQuery({
    queryKey: analyticsQueryKeys.timeseries(range),
    queryFn: ({ signal }) => getTimeseries(range, signal),
    enabled,
    ...ANALYTICS_QUERY_DEFAULTS,
  });
}

export function useAnalyticsBreakdown(
  range: Range,
  by: BreakdownBy,
  sort: BreakdownSort = "requests",
  limit = 5,
  enabled = true,
) {
  return useQuery({
    queryKey: analyticsQueryKeys.breakdown(range, by, sort, limit),
    queryFn: ({ signal }) => getBreakdown(range, by, sort, limit, signal),
    enabled,
    ...ANALYTICS_QUERY_DEFAULTS,
  });
}

export function useRecentUsageEvents(
  options: { limit?: number; status?: "success" | "error" } = {},
  enabled = true,
) {
  const limit = options.limit ?? 10;
  const status = options.status;
  return useQuery({
    queryKey: analyticsQueryKeys.recentEvents(limit, status),
    queryFn: ({ signal }) => getUsageEvents({ limit, status, signal }),
    enabled,
    ...ANALYTICS_QUERY_DEFAULTS,
  });
}

export function useHasAnyEvents(enabled = true) {
  return useQuery({
    queryKey: analyticsQueryKeys.hasAnyEvents(),
    queryFn: async ({ signal }) => {
      const events = await getUsageEvents({ limit: 1, signal });
      return events.length > 0;
    },
    enabled,
    staleTime: HAS_ANY_EVENTS_STALE_TIME_MS,
    refetchOnWindowFocus: true,
    retry: shouldRetryAnalyticsQuery,
  });
}

export function useLatencyDistribution(range: Range, enabled = true) {
  return useQuery({
    queryKey: analyticsQueryKeys.latencyDistribution(range),
    queryFn: ({ signal }) => getLatencyDistribution(range, signal),
    enabled,
    ...ANALYTICS_QUERY_DEFAULTS,
  });
}

export function useCostAnomalies(range: Range, enabled = true) {
  return useQuery({
    queryKey: analyticsQueryKeys.costAnomalies(range),
    queryFn: ({ signal }) => getCostAnomalies(range, signal),
    enabled,
    ...ANALYTICS_QUERY_DEFAULTS,
  });
}

export function useUsageEvents(
  options: Omit<GetUsageEventsOptions, "signal"> = {},
  enabled = true,
) {
  const limit = options.limit ?? 25;
  const offset = options.offset ?? 0;
  const status = options.status;
  const provider = options.provider;
  const model = options.model;
  const appName = options.appName;
  return useQuery({
    queryKey: analyticsQueryKeys.usageEvents({ limit, offset, status, provider, model, appName }),
    queryFn: ({ signal }) =>
      getUsageEvents({ limit, offset, status, provider, model, appName, signal }),
    enabled,
    ...ANALYTICS_QUERY_DEFAULTS,
  });
}
