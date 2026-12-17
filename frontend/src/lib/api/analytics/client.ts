import { parseRange, rangeToParams, type Range } from "@/lib/analytics/range";
import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import {
  parseBreakdownResponse,
  parseCostAnomaliesResponse,
  parseLatencyDistributionResponse,
  parseSummaryResponse,
  parseTimeseriesResponse,
  parseUsageEventsResponse,
} from "@/lib/api/analytics/validators";
import type {
  BreakdownBy,
  BreakdownResponse,
  BreakdownSort,
  CostAnomaliesResponse,
  LatencyDistributionResponse,
  SummaryResponse,
  TimeseriesResponse,
  UsageEventRead,
} from "@/lib/types";

const ALLOWED_BY: ReadonlySet<BreakdownBy> = new Set(["provider", "model", "app"]);
const ALLOWED_SORT: ReadonlySet<BreakdownSort> = new Set([
  "requests",
  "cost",
  "tokens",
  "errors",
  "p95",
]);
const ALLOWED_EVENT_STATUS = new Set<"success" | "error">(["success", "error"]);

export interface GetUsageEventsOptions {
  limit?: number;
  offset?: number;
  status?: "success" | "error";
  provider?: string;
  model?: string;
  appName?: string;
  signal?: AbortSignal;
}

function buildRangeQueryParams(range: Range, extra?: Record<string, string>): URLSearchParams {
  const safeRange = parseRange(range);
  const { from, to } = rangeToParams(safeRange);
  const params = new URLSearchParams({ from, to });
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      params.set(key, value);
    }
  }
  return params;
}

export async function getSummary(range: Range, signal?: AbortSignal): Promise<SummaryResponse> {
  const params = buildRangeQueryParams(range);
  const raw = await apiFetch<unknown>(`/api/v1/analytics/summary?${params.toString()}`, { signal });
  return parseSummaryResponse(raw);
}

export async function getTimeseries(
  range: Range,
  signal?: AbortSignal,
): Promise<TimeseriesResponse> {
  const safeRange = parseRange(range);
  const { from, to, interval } = rangeToParams(safeRange);
  const params = new URLSearchParams({ from, to, interval });
  const raw = await apiFetch<unknown>(`/api/v1/analytics/timeseries?${params.toString()}`, {
    signal,
  });
  return parseTimeseriesResponse(raw);
}

export async function getBreakdown(
  range: Range,
  by: BreakdownBy,
  sort: BreakdownSort = "requests",
  limit = 10,
  signal?: AbortSignal,
): Promise<BreakdownResponse> {
  if (!ALLOWED_BY.has(by) || !ALLOWED_SORT.has(sort)) {
    throw new ApiError({
      status: null,
      kind: "http",
      message: "Invalid breakdown request parameters.",
    });
  }
  const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
  if (!Number.isFinite(safeLimit)) {
    throw new ApiError({
      status: null,
      kind: "http",
      message: "Invalid breakdown limit.",
    });
  }

  const params = buildRangeQueryParams(range, {
    by,
    sort,
    limit: String(safeLimit),
  });
  const raw = await apiFetch<unknown>(`/api/v1/analytics/breakdown?${params.toString()}`, {
    signal,
  });
  return parseBreakdownResponse(raw);
}

export async function getLatencyDistribution(
  range: Range,
  signal?: AbortSignal,
): Promise<LatencyDistributionResponse> {
  const params = buildRangeQueryParams(range);
  const raw = await apiFetch<unknown>(
    `/api/v1/analytics/latency-distribution?${params.toString()}`,
    { signal },
  );
  return parseLatencyDistributionResponse(raw);
}

export async function getCostAnomalies(
  range: Range,
  signal?: AbortSignal,
): Promise<CostAnomaliesResponse> {
  const params = buildRangeQueryParams(range);
  const raw = await apiFetch<unknown>(`/api/v1/analytics/cost-anomalies?${params.toString()}`, {
    signal,
  });
  return parseCostAnomaliesResponse(raw);
}

function appendValidatedFilter(params: URLSearchParams, key: string, raw?: string): void {
  if (raw === undefined) return;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return;
  if (trimmed.length > 128) {
    throw new ApiError({
      status: null,
      kind: "http",
      message: `Invalid ${key} filter.`,
    });
  }
  params.set(key, trimmed);
}

export async function getUsageEvents(
  options: GetUsageEventsOptions = {},
): Promise<UsageEventRead[]> {
  const limit = Math.max(1, Math.min(100, Math.trunc(options.limit ?? 10)));
  if (!Number.isFinite(limit)) {
    throw new ApiError({
      status: null,
      kind: "http",
      message: "Invalid limit parameter.",
    });
  }
  const params = new URLSearchParams();
  params.set("limit", String(limit));

  if (options.offset !== undefined) {
    const offset = Math.trunc(options.offset);
    if (!Number.isFinite(offset) || offset < 0) {
      throw new ApiError({
        status: null,
        kind: "http",
        message: "Invalid offset parameter.",
      });
    }
    if (offset > 0) {
      params.set("offset", String(offset));
    }
  }

  if (options.status !== undefined) {
    if (!ALLOWED_EVENT_STATUS.has(options.status)) {
      throw new ApiError({
        status: null,
        kind: "http",
        message: "Invalid status filter.",
      });
    }
    params.set("status", options.status);
  }

  appendValidatedFilter(params, "provider", options.provider);
  appendValidatedFilter(params, "model", options.model);
  appendValidatedFilter(params, "app_name", options.appName);

  const raw = await apiFetch<unknown>(`/api/v1/usage/events?${params.toString()}`, {
    signal: options.signal,
  });
  return parseUsageEventsResponse(raw);
}
