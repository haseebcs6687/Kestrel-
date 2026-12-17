import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { AuthProvider, _resetAuthBootstrapForTests } from "@/app/auth";
import { ThemeProvider } from "@/app/theme";
import { DEFAULT_CHART_COLORS } from "@/components/charts/useChartTheme";
import {
  buildCostBreakdownAriaLabel,
  buildCostBreakdownOption,
  buildCostTimeseriesAriaLabel,
  buildCostTimeseriesOption,
} from "@/features/costs/costChartOptions";
import {
  aggregateErrorTypes,
  buildErrorsChartAriaLabel,
  buildErrorsChartOption,
  buildLatencyDistributionAriaLabel,
  buildLatencyDistributionOption,
  formatLatencyBucketLabel,
} from "@/features/performance/performanceChartOptions";
import { filterUsageEventsByDateRange } from "@/features/usage/usageFilters";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { clearAccessToken } from "@/lib/api/tokenStore";
import type {
  BreakdownResponse,
  CostAnomaliesResponse,
  LatencyDistributionResponse,
  SummaryResponse,
  TimeseriesResponse,
  UsageEventRead,
} from "@/lib/types";
import { CostsPage } from "@/pages/CostsPage";
import { PerformancePage } from "@/pages/PerformancePage";
import { UsagePage } from "@/pages/UsagePage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE_SUMMARY: SummaryResponse = {
  period: { from: "2026-12-17T00:00:00Z", to: "2026-12-18T00:00:00Z" },
  current: {
    requests: 1500,
    errors: 30,
    error_rate: 0.02,
    input_tokens: 90_000,
    output_tokens: 30_000,
    total_tokens: 120_000,
    measured_total_tokens: 100_000,
    estimated_total_tokens: 20_000,
    estimated_cost_usd: "18.42000000",
    priced_requests: 1350,
    unpriced_requests: 150,
    cost_coverage: 0.9,
    avg_latency_ms: 215.2,
    p50_latency_ms: 175.0,
    p95_latency_ms: 480.0,
    p99_latency_ms: 820.0,
  },
  previous: {
    requests: 1200,
    errors: 36,
    error_rate: 0.03,
    input_tokens: 80_000,
    output_tokens: 20_000,
    total_tokens: 100_000,
    measured_total_tokens: 90_000,
    estimated_total_tokens: 10_000,
    estimated_cost_usd: "15.00000000",
    priced_requests: 1080,
    unpriced_requests: 120,
    cost_coverage: 0.9,
    avg_latency_ms: 240.0,
    p50_latency_ms: 190.0,
    p95_latency_ms: 520.0,
    p99_latency_ms: 900.0,
  },
  filters: { provider: null, model: null, app_name: null },
};

const SAMPLE_TIMESERIES: TimeseriesResponse = {
  interval: "hour",
  points: [
    {
      bucket_start: "2026-12-17T22:00:00Z",
      partial: true,
      requests: 400,
      errors: 10,
      error_rate: 0.025,
      input_tokens: 30_000,
      output_tokens: 10_000,
      total_tokens: 40_000,
      estimated_cost_usd: "6.00000000",
      priced_requests: 360,
      avg_latency_ms: 205.0,
      p50_latency_ms: 165.0,
      p95_latency_ms: 460.0,
      p99_latency_ms: 790.0,
    },
    {
      bucket_start: "2026-12-17T23:00:00Z",
      partial: false,
      requests: 1100,
      errors: 20,
      error_rate: 0.0182,
      input_tokens: 60_000,
      output_tokens: 20_000,
      total_tokens: 80_000,
      estimated_cost_usd: "12.42000000",
      priced_requests: 990,
      avg_latency_ms: 220.0,
      p50_latency_ms: 180.0,
      p95_latency_ms: 490.0,
      p99_latency_ms: 830.0,
    },
  ],
};

const PROVIDER_BREAKDOWN: BreakdownResponse = {
  by: "provider",
  total_groups: 2,
  items: [
    {
      provider: "openai",
      model: null,
      app_name: null,
      requests: 900,
      errors: 10,
      error_rate: 0.0111,
      total_tokens: 80_000,
      estimated_cost_usd: "12.42000000",
      priced_requests: 850,
      avg_latency_ms: 200,
      p50_latency_ms: 170,
      p95_latency_ms: 410,
      share_of_requests: 0.6,
    },
    {
      provider: "anthropic",
      model: null,
      app_name: null,
      requests: 600,
      errors: 20,
      error_rate: 0.0333,
      total_tokens: 40_000,
      estimated_cost_usd: "6.00000000",
      priced_requests: 500,
      avg_latency_ms: 230,
      p50_latency_ms: 190,
      p95_latency_ms: 530,
      share_of_requests: 0.4,
    },
  ],
};

const MODEL_BREAKDOWN: BreakdownResponse = {
  by: "model",
  total_groups: 1,
  items: [
    {
      provider: "openai",
      model: "gpt-4o-mini",
      app_name: null,
      requests: 900,
      errors: 10,
      error_rate: 0.0111,
      total_tokens: 80_000,
      estimated_cost_usd: "12.42000000",
      priced_requests: 850,
      avg_latency_ms: 200,
      p50_latency_ms: 170,
      p95_latency_ms: 410,
      share_of_requests: 0.6,
    },
  ],
};

const SAMPLE_ANOMALIES: CostAnomaliesResponse = {
  parameters: { factor: 3.0, min_cost_usd: "0.01000000", baseline_days: 7 },
  note: "Costs are estimates at list price",
  unpriced_requests: 150,
  anomalies: [
    {
      day: "2026-12-17",
      app_name: "rag-indexer",
      cost_usd: "9.50000000",
      baseline_usd: "1.90000000",
      ratio: 5.0,
      requests: 310,
    },
  ],
};

const SAMPLE_DISTRIBUTION: LatencyDistributionResponse = {
  unit: "ms",
  successful_requests: 1470,
  buckets: [
    { lower_ms: 0, upper_ms: 100, count: 200 },
    { lower_ms: 100, upper_ms: 250, count: 800 },
    { lower_ms: 250, upper_ms: 500, count: 350 },
    { lower_ms: 500, upper_ms: 1000, count: 90 },
    { lower_ms: 1000, upper_ms: 2000, count: 20 },
    { lower_ms: 2000, upper_ms: 5000, count: 10 },
    { lower_ms: 5000, upper_ms: 10000, count: 0 },
    { lower_ms: 10000, upper_ms: null, count: 0 },
  ],
};

function makeEvents(count = 2): UsageEventRead[] {
  const baseMs = Date.parse("2026-12-17T23:30:00Z");
  return Array.from({ length: count }, (_, idx) => ({
    id: 1000 - idx,
    occurred_at: new Date(baseMs - idx * 60_000).toISOString(),
    received_at: new Date(baseMs - idx * 60_000 + 500).toISOString(),
    app_name: idx % 2 === 0 ? "demo-chatbot" : "rag-indexer",
    provider: idx % 2 === 0 ? "openai" : "anthropic",
    model: idx % 2 === 0 ? "gpt-4o-mini" : "claude-3-5-sonnet",
    input_tokens: 400 + idx,
    output_tokens: 120 + idx,
    total_tokens: 520 + 2 * idx,
    token_source: "reported",
    latency_ms: 180 + idx * 10,
    status: idx % 2 === 0 ? "success" : "error",
    error_type: idx % 2 === 0 ? null : "RateLimitError",
    input_price_per_1m_usd: idx % 2 === 0 ? "0.15000000" : null,
    output_price_per_1m_usd: idx % 2 === 0 ? "0.60000000" : null,
    estimated_cost_usd: idx % 2 === 0 ? "0.00013200" : null,
    cost_basis: idx % 2 === 0 ? "list_price" : "none",
  }));
}

function renderWithRoute(pathWithQuery: string, element: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 1 } },
  });
  const router = createMemoryRouter([{ path: "*", element }], {
    initialEntries: [pathWithQuery],
  });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe("Analytics pages (/usage, /costs, /performance) and pure chart safety", () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    window.localStorage.clear();
    _resetAuthBootstrapForTests();
    _resetSessionStateForTests();
    clearAccessToken();
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    const errors = consoleErrorSpy.mock.calls.map((c: unknown[]) => c.join(" "));
    const warns = consoleWarnSpy.mock.calls.map((c: unknown[]) => c.join(" "));
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(errors).toEqual([]);
    expect(warns).toEqual([]);
  });

  it("pure chart option builders and helpers maintain length parity, richText safety, and no HTML XSS", () => {
    const xssPayload = "<img src=x onerror=alert(1)>";
    const costTs = buildCostTimeseriesOption(
      SAMPLE_TIMESERIES.points,
      "hour",
      DEFAULT_CHART_COLORS,
    );
    expect(costTs.xAxis.name).toBe("UTC");
    expect(costTs.xAxis.data).toHaveLength(2);
    expect(costTs.series[0]?.data[0]?.itemStyle.opacity).toBe(0.45);
    expect(costTs.series[0]?.data[1]?.itemStyle.opacity).toBe(1);
    expect(costTs.tooltip.renderMode).toBe("richText");
    expect(costTs.tooltip.formatter([{ dataIndex: 1 }])).toContain("$12.42");
    expect(buildCostTimeseriesAriaLabel(SAMPLE_TIMESERIES.points, "hour", "18.42000000")).toContain(
      "$18.42",
    );

    const bdOption = buildCostBreakdownOption(
      [{ ...PROVIDER_BREAKDOWN.items[0]!, provider: xssPayload }],
      "provider",
      DEFAULT_CHART_COLORS,
    );
    expect(bdOption.tooltip.renderMode).toBe("richText");
    const bdTip = bdOption.tooltip.formatter([{ dataIndex: 0 }]);
    expect(bdTip).toContain("$12.42");
    expect(bdTip).not.toContain("<img");
    expect(buildCostBreakdownAriaLabel(PROVIDER_BREAKDOWN.items, "provider")).toContain(
      "2 entries",
    );

    const distOption = buildLatencyDistributionOption(
      SAMPLE_DISTRIBUTION.buckets,
      SAMPLE_DISTRIBUTION.successful_requests,
      DEFAULT_CHART_COLORS,
    );
    expect(distOption.xAxis.data).toHaveLength(8);
    expect(distOption.series[0]?.data).toHaveLength(8);
    expect(distOption.tooltip.renderMode).toBe("richText");
    expect(distOption.tooltip.formatter([{ dataIndex: 1 }])).toContain("100–250 ms");
    expect(formatLatencyBucketLabel({ lower_ms: 10000, upper_ms: null, count: 0 })).toBe(
      "10,000+ ms",
    );
    expect(
      buildLatencyDistributionAriaLabel(
        SAMPLE_DISTRIBUTION.buckets,
        SAMPLE_DISTRIBUTION.successful_requests,
      ),
    ).toContain("1,470 successful requests");

    const errOption = buildErrorsChartOption(
      SAMPLE_TIMESERIES.points,
      "hour",
      DEFAULT_CHART_COLORS,
    );
    expect(errOption.xAxis.name).toBe("UTC");
    expect(errOption.tooltip.renderMode).toBe("richText");
    expect(errOption.series[0]?.data[0]?.itemStyle.opacity).toBe(0.45);
    expect(errOption.tooltip.formatter([{ dataIndex: 0 }])).toContain("Errors: 10");
    expect(buildErrorsChartAriaLabel(SAMPLE_TIMESERIES.points, "hour")).toContain(
      "30 total errors",
    );

    const grouped = aggregateErrorTypes(makeEvents(4));
    expect(grouped).toHaveLength(1);
    expect(grouped[0]).toMatchObject({
      errorType: "RateLimitError",
      count: 2,
      share: 1,
      providers: "anthropic",
    });

    const oldAndNewEvents: UsageEventRead[] = [
      { ...makeEvents(1)[0]!, id: 1, occurred_at: "2026-12-17T23:00:00Z" },
      { ...makeEvents(1)[0]!, id: 2, occurred_at: "2026-12-01T00:00:00Z" },
    ];
    const narrowed = filterUsageEventsByDateRange(
      oldAndNewEvents,
      "24h",
      new Date("2026-12-18T00:00:00Z"),
    );
    expect(narrowed.map((e) => e.id)).toEqual([1]);
  });

  it("renders UsagePage with filters, pagination, cost dashes, empty/error states, and passes axe", async () => {
    const user = userEvent.setup();
    const requestedUrls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.endsWith("/api/v1/auth/refresh")) {
          return jsonResponse({ access_token: "tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            id: "u-1",
            email: "user@example.com",
            role: "viewer",
            is_active: true,
            workspace_id: "ws-1",
            created_at: "2026-12-01T00:00:00Z",
            last_login_at: null,
            workspace: { id: "ws-1", name: "Acme", slug: "acme" },
          });
        }
        if (url.includes("/api/v1/usage/events")) {
          if (url.includes("provider=missing")) {
            return jsonResponse([]);
          }
          if (url.includes("provider=boom")) {
            return jsonResponse({ detail: "Raw DB trace" }, 500);
          }
          // Return 26 rows on first page to enable Next pagination.
          return jsonResponse(url.includes("offset=25") ? makeEvents(3) : makeEvents(26));
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const view = renderWithRoute("/usage", <UsagePage />);
    expect((await screen.findAllByText("demo-chatbot")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("$0.0001").length).toBeGreaterThan(0);
    expect(screen.getAllByText("RateLimitError").length).toBeGreaterThan(0);
    expect(screen.getByText("Page 1 · Showing 25 events")).toBeInTheDocument();

    // Pagination Next -> offset=25
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(requestedUrls.some((u) => u.includes("offset=25"))).toBe(true));
    expect(await screen.findByText("Page 2 · Showing 3 events")).toBeInTheDocument();

    // Filter by status & provider -> resets page and passes query params
    await user.click(screen.getByRole("tab", { name: "Failed" }));
    await user.type(screen.getByLabelText("Provider"), "missing");
    await user.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(await screen.findByText("No matching usage events")).toBeInTheDocument();
    expect(
      requestedUrls.some((u) => u.includes("status=error") && u.includes("provider=missing")),
    ).toBe(true);

    // Safe error state without raw detail leakage
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await user.type(screen.getByLabelText("Provider"), "boom");
    await user.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(
      await screen.findByText("Something went wrong on our side. Please try again."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByText("Page 1 · Showing 25 events")).toBeInTheDocument();
    expect(await axe(view.container)).toHaveNoViolations();
  }, 15_000);

  it("renders CostsPage with Partial coverage banner, breakdowns, anomalies, data tables, and passes axe", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) {
          return jsonResponse({ access_token: "tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            id: "u-1",
            email: "admin@example.com",
            role: "admin",
            is_active: true,
            workspace_id: "ws-1",
            created_at: "2026-12-01T00:00:00Z",
            last_login_at: null,
            workspace: { id: "ws-1", name: "Acme", slug: "demo-acme" },
          });
        }
        if (url.includes("/api/v1/analytics/summary")) return jsonResponse(SAMPLE_SUMMARY);
        if (url.includes("/api/v1/analytics/timeseries")) return jsonResponse(SAMPLE_TIMESERIES);
        if (url.includes("/api/v1/analytics/breakdown") && url.includes("by=provider")) {
          return jsonResponse(PROVIDER_BREAKDOWN);
        }
        if (url.includes("/api/v1/analytics/breakdown") && url.includes("by=model")) {
          return jsonResponse(MODEL_BREAKDOWN);
        }
        if (url.includes("/api/v1/analytics/cost-anomalies")) {
          if (url.includes("2026-11-") || url.includes("7d")) {
            return jsonResponse({ ...SAMPLE_ANOMALIES, anomalies: [] });
          }
          return jsonResponse(SAMPLE_ANOMALIES);
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const view = renderWithRoute("/costs", <CostsPage />);
    expect(await screen.findByText("Sample data — this is a demo workspace")).toBeInTheDocument();
    expect(
      screen.getByText(/Priced: 90% of requests \(150 unpriced\) · Estimated at list price/),
    ).toBeInTheDocument();
    expect(screen.getAllByText("$18.42").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$12.42").length).toBeGreaterThan(0);
    expect(screen.getByText("rag-indexer")).toBeInTheDocument();
    expect(screen.getByText("5.0×")).toBeInTheDocument();

    // Accessible chart data tables exist
    expect(screen.getAllByText("Show data table").length).toBeGreaterThanOrEqual(3);
    expect(await axe(view.container)).toHaveNoViolations();

    // Switch range -> 30d still works cleanly
    await user.click(screen.getByRole("tab", { name: "30d" }));
    expect(screen.getByRole("tab", { name: "30d" })).toHaveAttribute("aria-selected", "true");
  }, 15_000);

  it("renders PerformancePage with latency distribution, percentiles, error analysis, empty/error states, and passes axe", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) {
          return jsonResponse({ access_token: "tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            id: "u-1",
            email: "admin@example.com",
            role: "admin",
            is_active: true,
            workspace_id: "ws-1",
            created_at: "2026-12-01T00:00:00Z",
            last_login_at: null,
            workspace: { id: "ws-1", name: "Acme", slug: "acme" },
          });
        }
        if (url.includes("/api/v1/analytics/summary")) return jsonResponse(SAMPLE_SUMMARY);
        if (url.includes("/api/v1/analytics/timeseries")) return jsonResponse(SAMPLE_TIMESERIES);
        if (url.includes("/api/v1/analytics/latency-distribution")) {
          return jsonResponse(SAMPLE_DISTRIBUTION);
        }
        if (url.includes("/api/v1/usage/events")) return jsonResponse(makeEvents(2));
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const view = renderWithRoute("/performance", <PerformancePage />);
    expect(await screen.findByText("175 ms")).toBeInTheDocument();
    expect(screen.getByText("480 ms")).toBeInTheDocument();
    expect(screen.getByText("820 ms")).toBeInTheDocument();
    expect(screen.getByText("2.00%")).toBeInTheDocument();
    expect(screen.getByText("100–250 ms")).toBeInTheDocument();
    expect(screen.getByText("RateLimitError")).toBeInTheDocument();
    expect(screen.getByText("30 errors (2.00%)")).toBeInTheDocument();

    expect(
      await screen.findByRole(
        "img",
        {
          name: "Latency distribution over 1,470 successful requests across 8 buckets",
        },
        { timeout: 8000 },
      ),
    ).toBeInTheDocument();
    expect(await axe(view.container)).toHaveNoViolations();
  }, 15_000);

  it("renders PerformancePage empty and error states cleanly with working Retry", async () => {
    const user = userEvent.setup();
    let distCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) {
          return jsonResponse({ access_token: "tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            id: "u-1",
            email: "admin@example.com",
            role: "admin",
            is_active: true,
            workspace_id: "ws-1",
            created_at: "2026-12-01T00:00:00Z",
            last_login_at: null,
            workspace: { id: "ws-1", name: "Acme", slug: "acme" },
          });
        }
        if (url.includes("/api/v1/analytics/summary")) {
          return jsonResponse({
            ...SAMPLE_SUMMARY,
            current: {
              ...SAMPLE_SUMMARY.current,
              requests: 0,
              errors: 0,
              error_rate: 0,
              p50_latency_ms: null,
              p95_latency_ms: null,
              p99_latency_ms: null,
              avg_latency_ms: null,
            },
          });
        }
        if (url.includes("/api/v1/analytics/timeseries")) {
          return jsonResponse({ interval: "hour", points: [] });
        }
        if (url.includes("/api/v1/analytics/latency-distribution")) {
          distCalls += 1;
          if (distCalls <= 2) {
            return jsonResponse({ detail: "boom" }, 500);
          }
          return jsonResponse({ unit: "ms", successful_requests: 0, buckets: [] });
        }
        if (url.includes("/api/v1/usage/events")) return jsonResponse([]);
        throw new Error(`Unexpected ${url}`);
      }),
    );

    renderWithRoute("/performance", <PerformancePage />);
    expect(
      await screen.findByText("Something went wrong on our side. Please try again."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No successful requests in this range")).toBeInTheDocument();
    expect(screen.getByText("No failed requests recorded")).toBeInTheDocument();
  });

  it("keeps ECharts out of router and page entry modules for lazy chunk splitting", () => {
    const srcRoot = path.resolve(import.meta.dirname, "..");
    for (const rel of [
      "app/router.tsx",
      "pages/UsagePage.tsx",
      "pages/CostsPage.tsx",
      "pages/PerformancePage.tsx",
      "pages/DashboardPage.tsx",
    ]) {
      const content = fs.readFileSync(path.join(srcRoot, rel), "utf8");
      expect(content).not.toContain('from "echarts');
      expect(content).not.toContain("@/components/charts/echarts");
      expect(content).not.toContain("dangerouslySetInnerHTML");
    }
  });
});
