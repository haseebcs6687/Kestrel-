import { parseRange, rangeToParams, type Range } from "@/lib/analytics/range";
import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import {
  parseBreakdownResponse,
  parseSummaryResponse,
  parseTimeseriesResponse,
  parseUsageEventsResponse,
} from "@/lib/api/analytics/validators";
import type {
  BreakdownBy,
  BreakdownResponse,
  BreakdownSort,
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
  status?: "success" | "error";
  signal?: AbortSignal;
}

export async function getSummary(range: Range, signal?: AbortSignal): Promise<SummaryResponse> {
  const safeRange = parseRange(range);
  const { from, to } = rangeToParams(safeRange);
  const params = new URLSearchParams({ from, to });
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

  const safeRange = parseRange(range);
  const { from, to } = rangeToParams(safeRange);
  const params = new URLSearchParams({
    from,
    to,
    by,
    sort,
    limit: String(safeLimit),
  });
  const raw = await apiFetch<unknown>(`/api/v1/analytics/breakdown?${params.toString()}`, {
    signal,
  });
  return parseBreakdownResponse(raw);
}

export async function getUsageEvents(
  options: GetUsageEventsOptions = {},
): Promise<UsageEventRead[]> {
  const limit = Math.max(1, Math.min(100, Math.trunc(options.limit ?? 10)));
  const params = new URLSearchParams();
  params.set("limit", String(limit));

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

  const raw = await apiFetch<unknown>(`/api/v1/usage/events?${params.toString()}`, {
    signal: options.signal,
  });
  return parseUsageEventsResponse(raw);
}
