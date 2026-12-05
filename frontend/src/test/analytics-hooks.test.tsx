import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANALYTICS_REFETCH_INTERVAL_MS,
  ANALYTICS_STALE_TIME_MS,
  HAS_ANY_EVENTS_STALE_TIME_MS,
  analyticsQueryKeys,
  shouldRetryAnalyticsQuery,
  useAnalyticsSummary,
  useHasAnyEvents,
} from "@/lib/api/analytics";
import { ApiError } from "@/lib/api/errors";

function createSummaryPayload() {
  return {
    period: { from: "2026-12-04T00:00:00Z", to: "2026-12-05T00:00:00Z" },
    current: {
      requests: 10,
      errors: 0,
      error_rate: 0,
      input_tokens: 100,
      output_tokens: 50,
      total_tokens: 150,
      measured_total_tokens: 150,
      estimated_total_tokens: 0,
      estimated_cost_usd: "0.00100000",
      priced_requests: 10,
      unpriced_requests: 0,
      cost_coverage: 1,
      avg_latency_ms: 100,
      p50_latency_ms: 100,
      p95_latency_ms: 120,
      p99_latency_ms: 130,
    },
    previous: {
      requests: 8,
      errors: 0,
      error_rate: 0,
      input_tokens: 80,
      output_tokens: 40,
      total_tokens: 120,
      measured_total_tokens: 120,
      estimated_total_tokens: 0,
      estimated_cost_usd: "0.00080000",
      priced_requests: 8,
      unpriced_requests: 0,
      cost_coverage: 1,
      avg_latency_ms: 110,
      p50_latency_ms: 110,
      p95_latency_ms: 130,
      p99_latency_ms: 140,
    },
    filters: { provider: null, model: null, app_name: null },
  };
}

describe("Analytics TanStack Query hooks", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("uses timestamp-free range query keys and recomputes from/to at fetch time", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-05T12:00:30Z"));

    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        requestedUrls.push(String(input));
        return new Response(JSON.stringify(createSummaryPayload()), { status: 200 });
      }),
    );

    const qc = new QueryClient({
      defaultOptions: { queries: { retryDelay: 1 } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useAnalyticsSummary("24h"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(requestedUrls).toHaveLength(1);
    const firstTo = new URL(requestedUrls[0] ?? "", "http://localhost").searchParams.get("to");
    expect(firstTo).toBe("2026-12-05T12:00:00.000Z");

    // Advance wall clock by 5 minutes and manually refetch — key stays identical while URL timestamps advance.
    vi.setSystemTime(new Date("2026-12-05T12:05:30Z"));
    await act(async () => {
      await result.current.refetch();
    });

    expect(requestedUrls).toHaveLength(2);
    const secondTo = new URL(requestedUrls[1] ?? "", "http://localhost").searchParams.get("to");
    expect(secondTo).toBe("2026-12-05T12:05:00.000Z");
    expect(secondTo).not.toBe(firstTo);

    const cacheKeys = qc
      .getQueryCache()
      .findAll()
      .map((q) => q.queryKey);
    expect(cacheKeys).toContainEqual(analyticsQueryKeys.summary("24h"));
    expect(JSON.stringify(cacheKeys)).not.toContain("2026-12-05");
  });

  it("retries once on network errors and 5xx, never on 401/403/422 or contract errors", async () => {
    for (const status of [401, 403, 422]) {
      expect(
        shouldRetryAnalyticsQuery(0, new ApiError({ status, kind: "http", message: "x" })),
      ).toBe(false);
    }
    expect(
      shouldRetryAnalyticsQuery(0, new ApiError({ status: null, kind: "contract", message: "x" })),
    ).toBe(false);
    expect(
      shouldRetryAnalyticsQuery(0, new ApiError({ status: null, kind: "network", message: "x" })),
    ).toBe(true);
    expect(
      shouldRetryAnalyticsQuery(1, new ApiError({ status: null, kind: "network", message: "x" })),
    ).toBe(false);
    expect(
      shouldRetryAnalyticsQuery(0, new ApiError({ status: 503, kind: "http", message: "x" })),
    ).toBe(true);

    // End-to-end hook check: 403 triggers 1 fetch; network error triggers 2 fetches (1 retry)
    const fetch403 = vi.fn(
      async () => new Response(JSON.stringify({ detail: "no" }), { status: 403 }),
    );
    vi.stubGlobal("fetch", fetch403);
    const qc1 = new QueryClient();
    const wrapper1 = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc1}>{children}</QueryClientProvider>
    );
    const { result: r403 } = renderHook(() => useAnalyticsSummary("24h"), { wrapper: wrapper1 });
    await waitFor(() => expect(r403.current.isError).toBe(true));
    expect(fetch403).toHaveBeenCalledTimes(1);

    const fetchNet = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    vi.stubGlobal("fetch", fetchNet);
    const qc2 = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
    const wrapper2 = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc2}>{children}</QueryClientProvider>
    );
    const { result: rNet } = renderHook(() => useAnalyticsSummary("24h"), { wrapper: wrapper2 });
    await waitFor(() => expect(rNet.current.isError).toBe(true));
    expect(fetchNet).toHaveBeenCalledTimes(2);
  });

  it("configures staleTime, refetchInterval, refetchIntervalInBackground, and useHasAnyEvents", async () => {
    expect(ANALYTICS_STALE_TIME_MS).toBe(30_000);
    expect(ANALYTICS_REFETCH_INTERVAL_MS).toBe(60_000);
    expect(HAS_ANY_EVENTS_STALE_TIME_MS).toBe(300_000);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200 })),
    );
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );

    const { result: hasAny } = renderHook(() => useHasAnyEvents(), { wrapper });
    await waitFor(() => expect(hasAny.current.isSuccess).toBe(true));
    expect(hasAny.current.data).toBe(false);

    const query = qc.getQueryCache().find({ queryKey: analyticsQueryKeys.hasAnyEvents() });
    expect((query?.options as { staleTime?: number } | undefined)?.staleTime).toBe(300_000);

    const summaryHook = renderHook(() => useAnalyticsSummary("7d"), { wrapper });
    const summaryQuery = qc.getQueryCache().find({ queryKey: analyticsQueryKeys.summary("7d") });
    const opts = summaryQuery?.options as {
      staleTime?: number;
      refetchInterval?: number;
      refetchIntervalInBackground?: boolean;
      refetchOnWindowFocus?: boolean;
    };
    expect(opts.staleTime).toBe(30_000);
    expect(opts.refetchInterval).toBe(60_000);
    expect(opts.refetchIntervalInBackground).toBe(false);
    expect(opts.refetchOnWindowFocus).toBe(true);
    summaryHook.unmount();
  });
});
