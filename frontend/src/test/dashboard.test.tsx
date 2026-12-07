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
import { DEFAULT_CHART_COLORS, type ChartThemeColors } from "@/components/charts/useChartTheme";
import {
  buildLatencyChartAriaLabel,
  buildLatencyChartOption,
  buildRequestsChartAriaLabel,
  buildRequestsChartOption,
} from "@/features/dashboard/chartOptions";
import { selectSparklinePoints } from "@/features/dashboard/KpiRow";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { clearAccessToken } from "@/lib/api/tokenStore";
import type {
  BreakdownResponse,
  SummaryResponse,
  TimeseriesResponse,
  UsageEventRead,
} from "@/lib/types";
import { DashboardPage } from "@/pages/DashboardPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const CHART_COLORS: ChartThemeColors = {
  primary: "rgb(81, 86, 190)",
  secondary: "rgb(133, 138, 240)",
  success: "rgb(42, 181, 125)",
  warning: "rgb(255, 191, 83)",
  danger: "rgb(253, 98, 94)",
  text: "rgb(49, 53, 51)",
  heading: "rgb(49, 53, 51)",
  mutedText: "rgb(95, 99, 104)",
  border: "rgb(233, 233, 239)",
  card: "rgb(255, 255, 255)",
  grid: "rgb(233, 233, 239)",
};

function makeSummary(overrides: Partial<SummaryResponse> = {}): SummaryResponse {
  return {
    period: { from: "2026-12-04T00:00:00Z", to: "2026-12-05T00:00:00Z" },
    current: {
      requests: 1200,
      errors: 12,
      error_rate: 0.01,
      input_tokens: 80_000,
      output_tokens: 20_000,
      total_tokens: 100_000,
      measured_total_tokens: 75_000,
      estimated_total_tokens: 25_000,
      estimated_cost_usd: "12.50000000",
      priced_requests: 1100,
      unpriced_requests: 100,
      cost_coverage: 0.9167,
      avg_latency_ms: 210.0,
      p50_latency_ms: 180.0,
      p95_latency_ms: 420.0,
      p99_latency_ms: 680.0,
    },
    previous: {
      requests: 1000,
      errors: 20,
      error_rate: 0.02,
      input_tokens: 90_000,
      output_tokens: 30_000,
      total_tokens: 120_000,
      measured_total_tokens: 90_000,
      estimated_total_tokens: 30_000,
      estimated_cost_usd: "10.00000000",
      priced_requests: 950,
      unpriced_requests: 50,
      cost_coverage: 0.95,
      avg_latency_ms: 240.0,
      p50_latency_ms: 200.0,
      p95_latency_ms: 500.0,
      p99_latency_ms: 750.0,
    },
    filters: { provider: null, model: null, app_name: null },
    ...overrides,
  };
}

const SAMPLE_TIMESERIES: TimeseriesResponse = {
  interval: "hour",
  points: [
    {
      bucket_start: "2026-12-05T10:00:00Z",
      partial: true,
      requests: 400,
      errors: 4,
      error_rate: 0.01,
      input_tokens: 30_000,
      output_tokens: 10_000,
      total_tokens: 40_000,
      estimated_cost_usd: "4.50000000",
      priced_requests: 370,
      avg_latency_ms: 200,
      p50_latency_ms: 170,
      p95_latency_ms: 390,
      p99_latency_ms: 610,
    },
    {
      bucket_start: "2026-12-05T11:00:00Z",
      partial: false,
      requests: 500,
      errors: 5,
      error_rate: 0.01,
      input_tokens: 35_000,
      output_tokens: 5_000,
      total_tokens: 40_000,
      estimated_cost_usd: "5.00000000",
      priced_requests: 460,
      avg_latency_ms: null,
      p50_latency_ms: null,
      p95_latency_ms: null,
      p99_latency_ms: null,
    },
    {
      bucket_start: "2026-12-05T12:00:00Z",
      partial: true,
      requests: 300,
      errors: 3,
      error_rate: 0.01,
      input_tokens: 15_000,
      output_tokens: 5_000,
      total_tokens: 20_000,
      estimated_cost_usd: "3.00000000",
      priced_requests: 270,
      avg_latency_ms: 220,
      p50_latency_ms: 190,
      p95_latency_ms: 420,
      p99_latency_ms: 680,
    },
  ],
};

const SAMPLE_PROVIDER_BREAKDOWN: BreakdownResponse = {
  by: "provider",
  total_groups: 2,
  items: [
    {
      provider: "openai",
      model: null,
      app_name: null,
      requests: 900,
      errors: 6,
      error_rate: 0.0067,
      total_tokens: 75_000,
      estimated_cost_usd: "9.00000000",
      priced_requests: 800,
      avg_latency_ms: 190,
      p50_latency_ms: 165,
      p95_latency_ms: 380,
      share_of_requests: 0.75,
    },
    {
      provider: "anthropic",
      model: null,
      app_name: null,
      requests: 300,
      errors: 6,
      error_rate: 0.02,
      total_tokens: 25_000,
      estimated_cost_usd: "3.50000000",
      priced_requests: 300,
      avg_latency_ms: 250,
      p50_latency_ms: 220,
      p95_latency_ms: 490,
      share_of_requests: 0.25,
    },
  ],
};

const SAMPLE_MODEL_BREAKDOWN: BreakdownResponse = {
  by: "model",
  total_groups: 1,
  items: [
    {
      provider: "openai",
      model: "demo-gpt-4o-mini",
      app_name: null,
      requests: 800,
      errors: 4,
      error_rate: 0.005,
      total_tokens: 64_000,
      estimated_cost_usd: "6.40000000",
      priced_requests: 800,
      avg_latency_ms: 185,
      p50_latency_ms: 160,
      p95_latency_ms: 340,
      share_of_requests: 0.6667,
    },
  ],
};

const SAMPLE_EVENTS: UsageEventRead[] = [
  {
    id: 101,
    occurred_at: "2026-12-05T12:15:00Z",
    received_at: "2026-12-05T12:15:01Z",
    app_name: "demo-chat",
    provider: "openai",
    model: "demo-gpt-4o-mini",
    input_tokens: 200,
    output_tokens: 100,
    total_tokens: 300,
    token_source: "reported",
    latency_ms: 240,
    status: "success",
    error_type: null,
    input_price_per_1m_usd: "0.15000000",
    output_price_per_1m_usd: "0.60000000",
    estimated_cost_usd: "0.00009000",
    cost_basis: "list_price",
  },
  {
    id: 102,
    occurred_at: "2026-12-05T12:10:00Z",
    received_at: "2026-12-05T12:10:01Z",
    app_name: "demo-agent",
    provider: "openai",
    model: "demo-unpriced-preview",
    input_tokens: 150,
    output_tokens: 50,
    total_tokens: 200,
    token_source: "estimated",
    latency_ms: 1150,
    status: "error",
    error_type: "rate_limit",
    input_price_per_1m_usd: null,
    output_price_per_1m_usd: null,
    estimated_cost_usd: null,
    cost_basis: "none",
  },
];

function renderDashboard(initialUrl = "/dashboard") {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  const router = createMemoryRouter(
    [
      {
        path: "/dashboard",
        element: <DashboardPage />,
      },
    ],
    { initialEntries: [initialUrl] },
  );
  const view = render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { qc, router, ...view };
}

function makeAuthFetchHandlers(workspaceSlug = "demo-kestrel") {
  return (url: string): Response | null => {
    if (url.endsWith("/api/v1/auth/refresh")) {
      return jsonResponse({ access_token: "tok", token_type: "bearer", expires_in: 900 });
    }
    if (url.endsWith("/api/v1/auth/me")) {
      return jsonResponse({
        id: "u-demo",
        email: "demo@example.com",
        role: "admin",
        is_active: true,
        workspace_id: "ws-demo",
        created_at: "2026-12-01T00:00:00Z",
        last_login_at: null,
        workspace: { id: "ws-demo", name: "Kestrel Demo Workspace", slug: workspaceSlug },
      });
    }
    return null;
  };
}

describe("DashboardPage, chart safety, code splitting, and accessibility", () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    _resetAuthBootstrapForTests();
    _resetSessionStateForTests();
    clearAccessToken();
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    const errors = consoleErrorSpy.mock.calls;
    const warnings = consoleWarnSpy.mock.calls;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("renders populated KPI cards, polarities, Partial coverage, demo banner, lazy charts, and UTC tables", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authResp = makeAuthFetchHandlers("demo-kestrel")(url);
        if (authResp) return authResp;
        if (url.includes("/api/v1/analytics/summary")) return jsonResponse(makeSummary());
        if (url.includes("/api/v1/analytics/timeseries")) return jsonResponse(SAMPLE_TIMESERIES);
        if (url.includes("by=provider")) return jsonResponse(SAMPLE_PROVIDER_BREAKDOWN);
        if (url.includes("by=model")) return jsonResponse(SAMPLE_MODEL_BREAKDOWN);
        if (url.includes("/api/v1/usage/events")) return jsonResponse(SAMPLE_EVENTS);
        throw new Error(`Unexpected fetch ${url}`);
      }),
    );

    const { container } = renderDashboard("/dashboard");

    expect(await screen.findByText("1,200")).toBeInTheDocument();
    expect(screen.getByTitle("1,200")).toBeInTheDocument();
    expect(screen.getByText("100,000")).toBeInTheDocument();
    expect(screen.getByTitle("100,000")).toBeInTheDocument();
    expect(screen.getByText("measured 75% / estimated 25%")).toBeInTheDocument();

    // Cost card checks
    expect(screen.getByText("$12.50")).toBeInTheDocument();
    expect(
      screen.queryAllByText("Partial").filter((el) => el.dataset.variant === "warning"),
    ).toHaveLength(0);
    expect(screen.getByText("Priced: 92% of requests · Partial")).toBeInTheDocument();
    expect(screen.getByText("100 requests unpriced")).toBeInTheDocument();
    expect(screen.getByText("Estimated at list price")).toBeInTheDocument();

    // Top models table uses 5 columns with provider subtitle and nowrap numeric cells
    const modelsTable = screen.getByRole("table", { name: "Top 5 models" });
    expect(Array.from(modelsTable.querySelectorAll("th")).map((th) => th.textContent)).toEqual([
      "Model",
      "Requests",
      "Tokens",
      "Est. cost",
      "p95",
    ]);
    expect(modelsTable).toHaveTextContent("demo-gpt-4o-mini");
    expect(modelsTable).toHaveTextContent("openai");
    expect(modelsTable.querySelectorAll("td.whitespace-nowrap").length).toBeGreaterThanOrEqual(4);

    // Recent requests keeps single-line tokens and latency cells
    const recentTable = screen.getByRole("table", { name: "Recent requests" });
    expect(recentTable.querySelectorAll("td.whitespace-nowrap").length).toBeGreaterThanOrEqual(4);

    // Error rate card
    expect(screen.getByText("1.00%")).toBeInTheDocument();
    expect(screen.getByText("12 of 1,200 requests failed")).toBeInTheDocument();

    // Demo banner for demo-* workspace
    expect(
      screen.getByText("Sample data — this is a demo workspace").closest('[role="status"]'),
    ).not.toBeNull();

    // Neutral grey badges for Requests (Up 20.0%) and Tokens (Down 16.7%)
    const neutralBadge = screen.getByText("20.0%").closest("[data-delta-tone]");
    expect(neutralBadge).toHaveAttribute("data-delta-tone", "neutral");
    const tokensBadge = screen.getByText("16.7%").closest("[data-delta-tone]");
    expect(tokensBadge).toHaveAttribute("data-delta-tone", "neutral");

    // Cost Up 25% -> lower_is_better -> red ("bad"); Error rate Down 1.00 pp -> good; Latency Down 16.0% -> good
    expect(screen.getByText("25.0%").closest("[data-delta-tone]")).toHaveAttribute(
      "data-delta-tone",
      "bad",
    );
    expect(screen.getByText("1.00 pp").closest("[data-delta-tone]")).toHaveAttribute(
      "data-delta-tone",
      "good",
    );
    expect(screen.getByText("16.0%").closest("[data-delta-tone]")).toHaveAttribute(
      "data-delta-tone",
      "good",
    );

    // Lazy charts awaited with findBy
    expect(
      await screen.findByRole(
        "img",
        { name: /Requests per hour, 3 hours, 1,200 total, 12 errors/ },
        { timeout: 8000 },
      ),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole(
        "img",
        { name: /Latency per hour over successful requests, 3 hours, p95 420 ms/ },
        { timeout: 8000 },
      ),
    ).toBeInTheDocument();

    // Accessible data-table fallback contains exact numbers
    const summaries = screen.getAllByText("Show data table");
    expect(summaries).toHaveLength(2);
    expect(screen.getAllByText("2026-12-05 10:00:00 UTC")).toHaveLength(2);
    expect(screen.getByText("rate_limit")).toBeInTheDocument();
    expect(screen.getByText(/Last updated .* UTC/)).toBeInTheDocument();

    const axeResults = await axe(container);
    expect(axeResults).toHaveNoViolations();
  }, 15_000);

  it("handles cost unpriced-only, Not comparable with prior requests, New delta when previous empty, and hides demo banner", async () => {
    const base = makeSummary();
    const customSummary: SummaryResponse = {
      ...base,
      current: {
        ...base.current,
        estimated_cost_usd: "0.00000000",
        priced_requests: 0,
        unpriced_requests: 50,
        cost_coverage: 0,
      },
      previous: {
        ...base.previous,
        requests: 100,
        errors: 0,
        error_rate: 0,
        total_tokens: 0,
        estimated_cost_usd: "10.00000000",
        priced_requests: 95,
        unpriced_requests: 5,
        cost_coverage: 0.95,
        p95_latency_ms: null,
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authResp = makeAuthFetchHandlers("acme-prod")(url);
        if (authResp) return authResp;
        if (url.includes("/api/v1/analytics/summary")) return jsonResponse(customSummary);
        if (url.includes("/api/v1/analytics/timeseries")) return jsonResponse(SAMPLE_TIMESERIES);
        if (url.includes("by=provider")) return jsonResponse(SAMPLE_PROVIDER_BREAKDOWN);
        if (url.includes("by=model")) return jsonResponse(SAMPLE_MODEL_BREAKDOWN);
        if (url.includes("/api/v1/usage/events")) return jsonResponse(SAMPLE_EVENTS);
        throw new Error(`Unexpected fetch ${url}`);
      }),
    );

    const firstView = renderDashboard("/dashboard");

    expect(await screen.findByText("No prices configured")).toBeInTheDocument();
    const costCard = screen.getByText("No prices configured").closest('[data-slot="card"]')!;
    expect(costCard).toHaveTextContent("—");
    expect(costCard).toHaveTextContent("50 requests unpriced");
    expect(screen.getByTestId("delta-not-comparable")).toHaveTextContent("Not comparable");
    expect(screen.getAllByText("New").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("Sample data — this is a demo workspace")).not.toBeInTheDocument();
    firstView.unmount();

    // When previous.requests === 0 (e.g. newly seeded demo workspace), all 4 KPI cards show New
    const freshPrevSummary: SummaryResponse = {
      ...base,
      previous: {
        requests: 0,
        errors: 0,
        error_rate: 0,
        input_tokens: 0,
        output_tokens: 0,
        total_tokens: 0,
        measured_total_tokens: 0,
        estimated_total_tokens: 0,
        estimated_cost_usd: "0.00000000",
        priced_requests: 0,
        unpriced_requests: 0,
        cost_coverage: null,
        avg_latency_ms: null,
        p50_latency_ms: null,
        p95_latency_ms: null,
        p99_latency_ms: null,
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authResp = makeAuthFetchHandlers("demo-kestrel")(url);
        if (authResp) return authResp;
        if (url.includes("/api/v1/analytics/summary")) return jsonResponse(freshPrevSummary);
        if (url.includes("/api/v1/analytics/timeseries")) return jsonResponse(SAMPLE_TIMESERIES);
        if (url.includes("by=provider")) return jsonResponse(SAMPLE_PROVIDER_BREAKDOWN);
        if (url.includes("by=model")) return jsonResponse(SAMPLE_MODEL_BREAKDOWN);
        if (url.includes("/api/v1/usage/events")) return jsonResponse(SAMPLE_EVENTS);
        throw new Error(`Unexpected fetch ${url}`);
      }),
    );

    renderDashboard("/dashboard");
    expect(await screen.findByText("$12.50")).toBeInTheDocument();
    expect(screen.queryByTestId("delta-not-comparable")).not.toBeInTheDocument();
    expect(screen.getAllByText("New")).toHaveLength(4);
  });

  it("renders onboarding card when workspace has zero telemetry anywhere, and empty-range state when range is empty", async () => {
    const emptySummary = makeSummary({
      current: {
        requests: 0,
        errors: 0,
        error_rate: 0,
        input_tokens: 0,
        output_tokens: 0,
        total_tokens: 0,
        measured_total_tokens: 0,
        estimated_total_tokens: 0,
        estimated_cost_usd: "0.00000000",
        priced_requests: 0,
        unpriced_requests: 0,
        cost_coverage: null,
        avg_latency_ms: null,
        p50_latency_ms: null,
        p95_latency_ms: null,
        p99_latency_ms: null,
      },
    });

    // Case 1: hasAnyEvents false -> Onboarding
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authResp = makeAuthFetchHandlers("acme-prod")(url);
        if (authResp) return authResp;
        if (url.includes("/api/v1/analytics/summary")) return jsonResponse(emptySummary);
        if (url.includes("/api/v1/analytics/timeseries")) {
          return jsonResponse({ interval: "hour", points: [] });
        }
        if (url.includes("/api/v1/analytics/breakdown")) {
          return jsonResponse({ by: "provider", total_groups: 0, items: [] });
        }
        if (url.includes("/api/v1/usage/events")) return jsonResponse([]);
        throw new Error(`Unexpected fetch ${url}`);
      }),
    );

    const view1 = renderDashboard("/dashboard");
    expect(await screen.findByText("No telemetry yet")).toBeInTheDocument();
    expect(
      screen.getByText(/Create an API key and send events following docs\/INGEST_API\.md/),
    ).toBeInTheDocument();
    expect(await axe(view1.container)).toHaveNoViolations();
    view1.unmount();

    // Case 2: hasAnyEvents true (limit=1 returns 1 old event), 24h range empty -> Empty-range cards
    _resetAuthBootstrapForTests();
    _resetSessionStateForTests();
    clearAccessToken();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authResp = makeAuthFetchHandlers("acme-prod")(url);
        if (authResp) return authResp;
        if (url.includes("/api/v1/analytics/summary")) return jsonResponse(emptySummary);
        if (url.includes("/api/v1/analytics/timeseries")) {
          return jsonResponse({ interval: "hour", points: [] });
        }
        if (url.includes("/api/v1/analytics/breakdown")) {
          return jsonResponse({ by: "provider", total_groups: 0, items: [] });
        }
        if (url.includes("/api/v1/usage/events")) {
          return jsonResponse(
            url.includes("limit=1&") || url.endsWith("limit=1") ? [SAMPLE_EVENTS[0]] : [],
          );
        }
        throw new Error(`Unexpected fetch ${url}`);
      }),
    );

    const view2 = renderDashboard("/dashboard");
    const emptyMsgs = await screen.findAllByText("No events in this range.");
    expect(emptyMsgs.length).toBeGreaterThanOrEqual(4);
    expect(screen.getAllByText("Try 7d or 30d.").length).toBeGreaterThanOrEqual(4);
    expect(await axe(view2.container)).toHaveNoViolations();
  }, 15_000);

  it("isolates per-card errors, refetches only the failed endpoint on Retry, and shows safe contract error", async () => {
    const user = userEvent.setup();
    let failProvider = true;
    const callCounts = {
      summary: 0,
      timeseries: 0,
      provider: 0,
      model: 0,
      events: 0,
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authResp = makeAuthFetchHandlers("demo-kestrel")(url);
        if (authResp) return authResp;
        if (url.includes("/api/v1/analytics/summary")) {
          callCounts.summary += 1;
          return jsonResponse(makeSummary());
        }
        if (url.includes("/api/v1/analytics/timeseries")) {
          callCounts.timeseries += 1;
          return jsonResponse(SAMPLE_TIMESERIES);
        }
        if (url.includes("by=provider")) {
          callCounts.provider += 1;
          if (failProvider) {
            // Contract mismatch from invalid JSON shape -> triggers safe contract message
            return jsonResponse({ by: "provider", total_groups: "RAW_SECRET_TEXT", items: [] });
          }
          return jsonResponse(SAMPLE_PROVIDER_BREAKDOWN);
        }
        if (url.includes("by=model")) {
          callCounts.model += 1;
          return jsonResponse(SAMPLE_MODEL_BREAKDOWN);
        }
        if (url.includes("/api/v1/usage/events")) {
          callCounts.events += 1;
          return jsonResponse(SAMPLE_EVENTS);
        }
        throw new Error(`Unexpected fetch ${url}`);
      }),
    );

    const { container } = renderDashboard("/dashboard");

    // Other cards render cleanly while provider card shows contract error + Retry
    expect(await screen.findByText("1,200")).toBeInTheDocument();
    expect(await screen.findByText("Unexpected response from the server.")).toBeInTheDocument();
    expect(screen.queryByText("RAW_SECRET_TEXT")).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    const summaryCountBefore = callCounts.summary;
    const providerCountBefore = callCounts.provider;

    failProvider = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("75.0% (900)")).toBeInTheDocument();
    expect(callCounts.provider).toBe(providerCountBefore + 1);
    expect(callCounts.summary).toBe(summaryCountBefore);
  }, 15_000);

  it("shows aria-busy skeletons while pending, handles ?range URL state, Refresh live announcement, and Recent status filter", async () => {
    const user = userEvent.setup();
    let resolveSummary!: (r: Response) => void;
    const requestedUrls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        const authResp = makeAuthFetchHandlers("demo-kestrel")(url);
        if (authResp) return Promise.resolve(authResp);
        if (
          url.includes("/api/v1/analytics/summary") &&
          requestedUrls.filter((u) => u.includes("/summary")).length === 1
        ) {
          return new Promise<Response>((resolve) => {
            resolveSummary = resolve;
          });
        }
        if (url.includes("/api/v1/analytics/summary"))
          return Promise.resolve(jsonResponse(makeSummary()));
        if (url.includes("/api/v1/analytics/timeseries"))
          return Promise.resolve(jsonResponse(SAMPLE_TIMESERIES));
        if (url.includes("by=provider"))
          return Promise.resolve(jsonResponse(SAMPLE_PROVIDER_BREAKDOWN));
        if (url.includes("by=model")) return Promise.resolve(jsonResponse(SAMPLE_MODEL_BREAKDOWN));
        if (url.includes("/api/v1/usage/events"))
          return Promise.resolve(jsonResponse(SAMPLE_EVENTS));
        return Promise.reject(new Error(`Unexpected ${url}`));
      }),
    );

    const { router } = renderDashboard("/dashboard?range=not-valid");

    // Skeletons while pending + invalid range falls back to 24h
    expect(await screen.findAllByTestId("stat-card-skeleton")).toHaveLength(4);
    expect(screen.getByRole("tab", { name: "24h" })).toHaveAttribute("aria-selected", "true");

    resolveSummary(jsonResponse(makeSummary()));
    expect(await screen.findByText("1,200")).toBeInTheDocument();

    // RangeTabs keyboard arrow -> 7d updates URL and requests interval=hour
    const tab24h = screen.getByRole("tab", { name: "24h" });
    tab24h.focus();
    await user.keyboard("{ArrowRight}");
    await waitFor(() => expect(router.state.location.search).toBe("?range=7d"));
    expect(
      requestedUrls.some(
        (u) => u.includes("/api/v1/analytics/timeseries") && u.includes("interval=hour"),
      ),
    ).toBe(true);

    // Click 30d -> interval=day
    await user.click(screen.getByRole("tab", { name: "30d" }));
    await waitFor(() => expect(router.state.location.search).toBe("?range=30d"));
    expect(
      requestedUrls.some(
        (u) => u.includes("/api/v1/analytics/timeseries") && u.includes("interval=day"),
      ),
    ).toBe(true);

    // Refresh button announces in live region
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => {
      const liveRegions = screen.getAllByRole("status");
      expect(
        liveRegions.some((el) => /Updated at \d{2}:\d{2} UTC/.test(el.textContent ?? "")),
      ).toBe(true);
    });

    // Recent requests status tabs trigger status=success / status=error
    await user.click(screen.getByRole("tab", { name: "Success" }));
    await waitFor(() =>
      expect(
        requestedUrls.some(
          (u) => u.includes("/api/v1/usage/events") && u.includes("status=success"),
        ),
      ).toBe(true),
    );
    await user.click(screen.getByRole("tab", { name: "Failed" }));
    await waitFor(() =>
      expect(
        requestedUrls.some((u) => u.includes("/api/v1/usage/events") && u.includes("status=error")),
      ).toBe(true),
    );
  });

  it("escapes XSS payloads as literal text, forbids HTML formatters/dangerouslySetInnerHTML, and keeps ECharts split out of entry preloads", async () => {
    const xssApp = "<img src=x onerror=alert(1)>";
    const xssModel = '"><script>x</script>';
    const xssProvider = "<svg onload=alert(1)>";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authResp = makeAuthFetchHandlers("demo-kestrel")(url);
        if (authResp) return authResp;
        if (url.includes("/api/v1/analytics/summary")) return jsonResponse(makeSummary());
        if (url.includes("/api/v1/analytics/timeseries")) return jsonResponse(SAMPLE_TIMESERIES);
        if (url.includes("by=provider")) {
          return jsonResponse({
            by: "provider",
            total_groups: 1,
            items: [
              {
                ...SAMPLE_PROVIDER_BREAKDOWN.items[0],
                provider: xssProvider,
              },
            ],
          });
        }
        if (url.includes("by=model")) {
          return jsonResponse({
            by: "model",
            total_groups: 1,
            items: [
              {
                ...SAMPLE_MODEL_BREAKDOWN.items[0],
                provider: xssProvider,
                model: xssModel,
              },
            ],
          });
        }
        if (url.includes("/api/v1/usage/events")) {
          return jsonResponse([
            {
              ...SAMPLE_EVENTS[0],
              app_name: xssApp,
              model: xssModel,
              provider: xssProvider,
            },
          ]);
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const { container } = renderDashboard("/dashboard");

    expect(await screen.findByText(xssApp)).toBeInTheDocument();
    expect(screen.getAllByText(xssModel).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(xssProvider).length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector("img, script, svg[onload]")).toBeNull();

    // Pure chart options safety checks
    const reqOpt = buildRequestsChartOption(SAMPLE_TIMESERIES.points, "hour", CHART_COLORS);
    const latOpt = buildLatencyChartOption(SAMPLE_TIMESERIES.points, "hour", CHART_COLORS);

    expect(reqOpt.xAxis.name).toBe("UTC");
    expect(reqOpt.xAxis.nameLocation).toBe("end");
    expect(reqOpt.legend.top).toBe(0);
    expect(reqOpt.legend.right).toBe(16);
    expect(latOpt.xAxis.name).toBe("UTC");
    expect(latOpt.xAxis.nameLocation).toBe("end");
    expect(latOpt.legend.top).toBe(0);
    expect(latOpt.legend.right).toBe(16);

    // Sparkline excludes boundary partial points
    expect(selectSparklinePoints(SAMPLE_TIMESERIES.points)).toHaveLength(1);
    expect(selectSparklinePoints(SAMPLE_TIMESERIES.points)[0]?.requests).toBe(500);

    // Hourly > 48h includes UTC date while daily keeps "Nov 6"
    const multiDayHourly = [
      { ...SAMPLE_TIMESERIES.points[1]!, bucket_start: "2026-12-01T13:00:00Z" },
      { ...SAMPLE_TIMESERIES.points[1]!, bucket_start: "2026-12-04T15:00:00Z" },
    ];
    expect(buildRequestsChartOption(multiDayHourly, "hour").xAxis.data).toEqual([
      "Dec 1 13:00",
      "Dec 4 15:00",
    ]);
    expect(
      buildLatencyChartOption(
        [{ ...SAMPLE_TIMESERIES.points[1]!, bucket_start: "2026-11-06T00:00:00Z" }],
        "day",
      ).xAxis.data,
    ).toEqual(["Nov 6"]);
    expect(reqOpt.series[0]?.data).toHaveLength(SAMPLE_TIMESERIES.points.length);
    expect(reqOpt.series[1]?.data).toHaveLength(SAMPLE_TIMESERIES.points.length);
    expect(reqOpt.series[0]?.data[0]?.itemStyle.opacity).toBe(0.45);
    expect(reqOpt.series[0]?.data[1]?.itemStyle.opacity).toBe(1);
    expect(reqOpt.tooltip.renderMode).toBe("richText");
    expect(latOpt.tooltip.renderMode).toBe("richText");
    expect(latOpt.series.every((s) => s.connectNulls === false)).toBe(true);
    expect(latOpt.series.map((s) => s.name)).toEqual(["p50", "p95", "p99"]);

    const tooltipOut = reqOpt.tooltip.formatter([{ dataIndex: 0 }]);
    expect(tooltipOut).toContain("(partial)");
    expect(tooltipOut).not.toMatch(/<[a-z!/]/i);

    expect(buildRequestsChartAriaLabel(SAMPLE_TIMESERIES.points, "hour")).toContain("1,200 total");
    expect(buildLatencyChartAriaLabel(SAMPLE_TIMESERIES.points, "hour", 420)).toContain(
      "p95 420 ms",
    );

    // Verify no dangerouslySetInnerHTML in src/features or src/pages and no eager ECharts in entry/auth routes
    const srcRoot = path.resolve(import.meta.dirname, "..");
    for (const dirName of ["features", "pages"]) {
      const targetDir = path.join(srcRoot, dirName);
      const stack = [targetDir];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
          const full = path.join(cur, entry.name);
          if (entry.isDirectory()) stack.push(full);
          else if (/\.(ts|tsx)$/.test(entry.name)) {
            const content = fs.readFileSync(full, "utf8");
            expect(content).not.toContain("dangerouslySetInnerHTML");
          }
        }
      }
    }

    for (const rel of [
      "App.tsx",
      "app/router.tsx",
      "pages/LoginPage.tsx",
      "pages/RegisterPage.tsx",
      "pages/DashboardPage.tsx",
    ]) {
      const content = fs.readFileSync(path.join(srcRoot, rel), "utf8");
      expect(content).not.toContain('from "echarts');
      expect(content).not.toContain("@/components/charts/echarts");
    }

    const distHtmlPath = path.resolve(srcRoot, "..", "dist", "index.html");
    if (fs.existsSync(distHtmlPath)) {
      const html = fs.readFileSync(distHtmlPath, "utf8");
      expect(html).not.toMatch(/echarts|useChartTheme|TimeseriesChart|Sparkline/i);
    }
  });

  it("builds chart options without explicit colors matching CSS fallback tokens", () => {
    const reqDefault = buildRequestsChartOption(SAMPLE_TIMESERIES.points, "hour");
    const reqExplicit = buildRequestsChartOption(
      SAMPLE_TIMESERIES.points,
      "hour",
      DEFAULT_CHART_COLORS,
    );
    expect(reqDefault.color).toEqual(reqExplicit.color);
    expect(reqDefault.series).toEqual(reqExplicit.series);

    const latDefault = buildLatencyChartOption(SAMPLE_TIMESERIES.points, "day");
    const latExplicit = buildLatencyChartOption(SAMPLE_TIMESERIES.points, "day", CHART_COLORS);
    expect(latDefault.color).toEqual(latExplicit.color);
    expect(latDefault.series).toEqual(latExplicit.series);
  });
});
