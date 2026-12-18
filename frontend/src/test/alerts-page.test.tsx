import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { AuthProvider, _resetAuthBootstrapForTests } from "@/app/auth";
import { ThemeProvider } from "@/app/theme";
import { AppShell } from "@/components/layout/AppShell";
import { ApiError, SAFE_CONTRACT_ERROR_MESSAGE } from "@/lib/api";
import {
  parseAlert,
  parseAlertEvaluateResponse,
  parseAlertList,
  parseAlertRule,
  parseAlertRuleList,
  parseAlertSummaryResponse,
} from "@/lib/api/alerts";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { clearAccessToken } from "@/lib/api/tokenStore";
import type {
  AlertEvaluateResponse,
  AlertRead,
  AlertRuleRead,
  AlertSummaryResponse,
} from "@/lib/types";
import {
  validateAlertRuleName,
  validateAlertThreshold,
  validateAlertWindowMinutes,
  validateOptionalScopeProvider,
} from "@/lib/validation/setupForms";
import { AlertsPage } from "@/pages/AlertsPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeRule(overrides: Partial<AlertRuleRead> = {}): AlertRuleRead {
  return {
    id: "rule-1",
    workspace_id: "ws-1",
    name: "High error rate",
    metric: "error_rate",
    comparator: "gt",
    threshold: "0.05000000",
    window_minutes: 60,
    scope_provider: "openai",
    scope_model: null,
    severity: "critical",
    is_enabled: true,
    created_by_user_id: "u-1",
    created_at: "2026-12-18T00:00:00Z",
    updated_at: "2026-12-18T00:00:00Z",
    ...overrides,
  };
}

function makeAlert(overrides: Partial<AlertRead> = {}): AlertRead {
  return {
    id: "alert-1",
    workspace_id: "ws-1",
    rule_id: "rule-1",
    rule_name: "High error rate",
    metric: "error_rate",
    comparator: "gt",
    threshold: "0.05000000",
    dedupe_key: "rule:rule-1:p:openai:m:*",
    status: "firing",
    severity: "critical",
    summary: "High error rate: error_rate is 0.25000000 (threshold > 0.05000000)",
    observed_value: "0.25000000",
    fired_at: "2026-12-18T01:00:00Z",
    resolved_at: null,
    acknowledged_at: null,
    acknowledged_by_user_id: null,
    ...overrides,
  };
}

function renderAlertsWithShell() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 1 } },
  });
  const router = createMemoryRouter(
    [
      {
        element: <AppShell />,
        children: [{ path: "/alerts", element: <AlertsPage /> }],
      },
    ],
    { initialEntries: ["/alerts"] },
  );
  const rendered = render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { ...rendered, queryClient: qc };
}

describe("Alerts page, notification bell, validators, RBAC, and accessibility", () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    _resetAuthBootstrapForTests();
    _resetSessionStateForTests();
    clearAccessToken();
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    const errors = consoleErrorSpy.mock.calls.map((c: unknown[]) => c.join(" "));
    const warns = consoleWarnSpy.mock.calls.map((c: unknown[]) => c.join(" "));
    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(errors).toEqual([]);
    expect(warns).toEqual([]);
  });

  it("allows viewer read-only access with notification bell badge and hides admin buttons", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        return jsonResponse({ access_token: "viewer-tok", token_type: "bearer", expires_in: 900 });
      }
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          id: "u-viewer",
          email: "viewer@example.com",
          role: "viewer",
          is_active: true,
          workspace_id: "ws-1",
          created_at: "2026-12-18T00:00:00Z",
          last_login_at: null,
          workspace: { id: "ws-1", name: "Acme", slug: "acme" },
        });
      }
      if (url.endsWith("/api/v1/alerts/summary")) {
        const summary: AlertSummaryResponse = {
          firing_count: 2,
          unacknowledged_firing_count: 1,
          critical_firing_count: 1,
        };
        return jsonResponse(summary);
      }
      if (url.endsWith("/api/v1/alerts/rules")) {
        return jsonResponse([makeRule()]);
      }
      if (url.includes("/api/v1/alerts")) {
        return jsonResponse([makeAlert()]);
      }
      return jsonResponse({ detail: "not found" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderAlertsWithShell();

    expect(await screen.findByText("High error rate")).toBeInTheDocument();
    expect(screen.getByTestId("notification-bell-badge")).toHaveTextContent("1");
    expect(screen.getByTestId("notification-bell-link")).toHaveAttribute("href", "/alerts");

    // Admin actions hidden for viewer
    expect(screen.queryByRole("button", { name: /new rule/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /evaluate now/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /acknowledge/i })).not.toBeInTheDocument();

    // Viewer can switch to Rules tab and inspect configured rule read-only
    await userEvent.click(screen.getByRole("tab", { name: "Rules" }));
    expect(await screen.findByText("Enabled")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^delete$/i })).not.toBeInTheDocument();

    expect(await axe(container)).toHaveNoViolations();
  });

  it("supports admin create, evaluate, acknowledge, toggle, delete, and empty states", async () => {
    const user = userEvent.setup();
    let rules: AlertRuleRead[] = [makeRule()];
    let alerts: AlertRead[] = [makeAlert()];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.endsWith("/api/v1/auth/refresh")) {
        return jsonResponse({ access_token: "admin-tok", token_type: "bearer", expires_in: 900 });
      }
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          id: "u-admin",
          email: "admin@example.com",
          role: "admin",
          is_active: true,
          workspace_id: "ws-1",
          created_at: "2026-12-18T00:00:00Z",
          last_login_at: null,
          workspace: { id: "ws-1", name: "Acme", slug: "acme" },
        });
      }
      if (url.endsWith("/api/v1/alerts/summary")) {
        const firing = alerts.filter((a) => a.status === "firing");
        return jsonResponse({
          firing_count: firing.length,
          unacknowledged_firing_count: firing.filter((a) => !a.acknowledged_at).length,
          critical_firing_count: firing.filter((a) => a.severity === "critical").length,
        });
      }
      if (url.endsWith("/api/v1/alerts/rules") && method === "GET") {
        return jsonResponse(rules);
      }
      if (url.endsWith("/api/v1/alerts/rules") && method === "POST") {
        const created = makeRule({
          id: "rule-2",
          name: "Daily cost cap",
          metric: "cost_usd_daily",
          comparator: "gte",
          threshold: "25.00000000",
          window_minutes: 1440,
          scope_provider: null,
          severity: "warning",
        });
        rules = [created, ...rules];
        return jsonResponse(created, 201);
      }
      if (url.endsWith("/api/v1/alerts/rules/rule-2") && method === "PATCH") {
        rules = rules.map((r) => (r.id === "rule-2" ? { ...r, is_enabled: false } : r));
        return jsonResponse(rules.find((r) => r.id === "rule-2"));
      }
      if (url.endsWith("/api/v1/alerts/rules/rule-1") && method === "DELETE") {
        rules = rules.filter((r) => r.id !== "rule-1");
        alerts = alerts.filter((a) => a.rule_id !== "rule-1");
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/api/v1/alerts/rules/rule-2") && method === "DELETE") {
        rules = rules.filter((r) => r.id !== "rule-2");
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/api/v1/alerts/evaluate") && method === "POST") {
        const evalRes: AlertEvaluateResponse = {
          evaluated_rules: rules.filter((r) => r.is_enabled).length,
          fired: 0,
          kept_firing: 1,
          resolved: 0,
          noop: 0,
        };
        return jsonResponse(evalRes);
      }
      if (url.endsWith("/api/v1/alerts/alert-1/acknowledge") && method === "POST") {
        alerts = alerts.map((a) =>
          a.id === "alert-1" ? { ...a, acknowledged_at: "2026-12-18T01:05:00Z" } : a,
        );
        return jsonResponse(alerts[0]);
      }
      if (url.includes("/api/v1/alerts") && method === "GET") {
        return jsonResponse(alerts);
      }
      return jsonResponse({ detail: "not found" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAlertsWithShell();

    expect(await screen.findByTestId("notification-bell-badge")).toHaveTextContent("1");

    // Acknowledge firing alert
    await user.click(screen.getByRole("button", { name: "Acknowledge" }));
    await waitFor(() => {
      expect(screen.queryByTestId("notification-bell-badge")).not.toBeInTheDocument();
    });

    // Evaluate now
    await user.click(screen.getByRole("button", { name: /evaluate now/i }));
    expect(await screen.findByText(/Evaluated 1 rules/i)).toBeInTheDocument();

    // Create rule
    await user.click(screen.getByRole("button", { name: /new rule/i }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Rule name"), "Daily cost cap");
    await user.selectOptions(within(dialog).getByLabelText("Metric"), "cost_usd_daily");
    await user.selectOptions(within(dialog).getByLabelText("Condition"), "gte");
    await user.selectOptions(within(dialog).getByLabelText("Severity"), "warning");
    await user.click(within(dialog).getByRole("button", { name: "Create rule" }));

    expect(await screen.findByText("Alert rule created.")).toBeInTheDocument();

    // Switch to Rules tab, toggle rule-2, delete rules to verify empty state
    await user.click(screen.getByRole("tab", { name: "Rules" }));
    expect(await screen.findByText("Daily cost cap")).toBeInTheDocument();

    const disableButtons = screen.getAllByRole("button", { name: "Disable" });
    await user.click(disableButtons[0]!);
    expect(await screen.findByText("Disabled")).toBeInTheDocument();

    for (let i = 0; i < 2; i += 1) {
      const delButtons = screen.getAllByRole("button", { name: "Delete" });
      await user.click(delButtons[0]!);
      const confirmDialog = await screen.findByRole("alertdialog");
      await user.click(within(confirmDialog).getByRole("button", { name: "Delete rule" }));
    }

    expect(await screen.findByText("No alert rules configured")).toBeInTheDocument();
  });

  it("validates alert form helpers and fails closed on invalid alert API contracts", async () => {
    expect(validateAlertRuleName("  ").ok).toBe(false);
    expect(validateAlertRuleName("High errors").ok).toBe(true);
    expect(validateAlertThreshold("-1").ok).toBe(false);
    expect(validateAlertThreshold("1e5").ok).toBe(false);
    expect(validateAlertThreshold("0.05")).toEqual({ ok: true, value: "0.05000000" });
    expect(validateAlertWindowMinutes("0").ok).toBe(false);
    expect(validateAlertWindowMinutes("60")).toEqual({ ok: true, value: 60 });
    expect(validateOptionalScopeProvider(" OpenAI ")).toEqual({ ok: true, value: "openai" });

    expect(parseAlertRule(makeRule()).threshold).toBe("0.05000000");
    expect(parseAlertRuleList([makeRule()])).toHaveLength(1);
    expect(parseAlert(makeAlert()).observed_value).toBe("0.25000000");
    expect(parseAlertList([makeAlert()])).toHaveLength(1);
    expect(
      parseAlertEvaluateResponse({
        evaluated_rules: 1,
        fired: 1,
        kept_firing: 0,
        resolved: 0,
        noop: 0,
      }).fired,
    ).toBe(1);
    expect(
      parseAlertSummaryResponse({
        firing_count: 1,
        unacknowledged_firing_count: 1,
        critical_firing_count: 0,
      }).unacknowledged_firing_count,
    ).toBe(1);

    expect(() => parseAlertRule({ ...makeRule(), threshold: "not-a-money-string" })).toThrowError(
      ApiError,
    );
    expect(() => parseAlert({ ...makeAlert(), status: "unknown" })).toThrowError(ApiError);
    expect(() => parseAlertSummaryResponse({ firing_count: -1 })).toThrowError(ApiError);

    try {
      parseAlertRuleList("bad-payload");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).kind).toBe("contract");
      expect((err as ApiError).message).toBe(SAFE_CONTRACT_ERROR_MESSAGE);
    }

    // Error state + Retry works cleanly
    let attempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith("/api/v1/auth/refresh")) {
          return jsonResponse({ access_token: "tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            id: "u-admin",
            email: "admin@example.com",
            role: "admin",
            is_active: true,
            workspace_id: "ws-1",
            created_at: "2026-12-18T00:00:00Z",
            last_login_at: null,
            workspace: { id: "ws-1", name: "Acme", slug: "acme" },
          });
        }
        if (url.endsWith("/api/v1/alerts/summary")) {
          return jsonResponse({
            firing_count: 0,
            unacknowledged_firing_count: 0,
            critical_firing_count: 0,
          });
        }
        if (url.endsWith("/api/v1/alerts/rules")) {
          return jsonResponse([]);
        }
        if (url.includes("/api/v1/alerts")) {
          attempts += 1;
          if (attempts <= 2) {
            return jsonResponse({ detail: "boom" }, 500);
          }
          return jsonResponse([]);
        }
        return jsonResponse({ detail: "not found" }, 404);
      }),
    );

    renderAlertsWithShell();
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No alerts recorded")).toBeInTheDocument();

    // Verify lazy /alerts route exists in router.tsx source
    const routerSource = fs.readFileSync(path.resolve(process.cwd(), "src/app/router.tsx"), "utf8");
    expect(routerSource).toContain('path: "/alerts"');
  });
});
