import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { ThemeProvider } from "@/app/theme";
import { AppShell } from "@/components/layout/AppShell";
import { DashboardPage } from "@/pages/DashboardPage";
import DesignSystemPage from "@/pages/DesignSystemPage";

describe("Accessibility (axe-core)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("has no axe violations on AppShell + DashboardPage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/usage/events")) {
          return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              period: { from: "2026-12-04T00:00:00Z", to: "2026-12-05T00:00:00Z" },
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
              filters: { provider: null, model: null, app_name: null },
            }),
            { status: 200 },
          ),
        );
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/dashboard"]}>
          <ThemeProvider>
            <AppShell>
              <DashboardPage />
            </AppShell>
          </ThemeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText("No telemetry yet");
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("has no axe violations on DesignSystemPage", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/design-system"]}>
        <ThemeProvider>
          <DesignSystemPage />
        </ThemeProvider>
      </MemoryRouter>,
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
