import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, _resetAuthBootstrapForTests } from "@/app/auth";
import { ThemeProvider } from "@/app/theme";
import { AppShell } from "@/components/layout/AppShell";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { clearAccessToken } from "@/lib/api/tokenStore";
import { SIDEBAR_STORAGE_KEY } from "@/lib/storage";

describe("AppShell and Sidebar navigation", () => {
  beforeEach(() => {
    window.localStorage.clear();
    _resetAuthBootstrapForTests();
    _resetSessionStateForTests();
    clearAccessToken();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders only enabled navigation items and sets aria-current on active route", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <ThemeProvider>
          <AppShell>
            <div>Dashboard content</div>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const dashboardLink = within(nav).getByRole("link", { name: "Dashboard" });
    expect(dashboardLink).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Usage" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Costs" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Performance" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Alerts" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Providers" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Settings" })).toBeInTheDocument();

    expect(within(nav).queryByText("API Keys")).not.toBeInTheDocument();
    expect(within(nav).queryByText("Users")).not.toBeInTheDocument();
    expect(within(nav).queryByText("Audit Log")).not.toBeInTheDocument();
    expect(screen.getByText("Not signed in")).toBeInTheDocument();
  });

  it("toggles sidebar collapsed state and persists it to localStorage", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <ThemeProvider>
          <AppShell>
            <div>Content</div>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    const toggleBtn = screen.getByRole("button", { name: "Collapse sidebar" });
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

    await user.click(toggleBtn);
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("collapsed");
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("opens mobile drawer and closes it when Escape is pressed", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <ThemeProvider>
          <AppShell>
            <div>Content</div>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    expect(screen.getByRole("dialog", { name: "Navigation menu" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument();
  });

  it("shows API Keys + Pricing under CONFIGURE for admin, and hides API Keys for viewer", async () => {
    for (const role of ["admin", "viewer"] as const) {
      _resetAuthBootstrapForTests();
      _resetSessionStateForTests();
      clearAccessToken();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.endsWith("/api/v1/auth/refresh")) {
            return new Response(
              JSON.stringify({ access_token: "tok", token_type: "bearer", expires_in: 900 }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          if (url.endsWith("/api/v1/auth/me")) {
            return new Response(
              JSON.stringify({
                id: "u-1",
                email: `${role}@example.com`,
                role,
                is_active: true,
                workspace_id: "ws-1",
                created_at: "2026-12-01T00:00:00Z",
                last_login_at: null,
                workspace: { id: "ws-1", name: "Acme", slug: "acme" },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          if (url.endsWith("/api/v1/alerts/summary")) {
            return new Response(
              JSON.stringify({
                firing_count: 0,
                unacknowledged_firing_count: 0,
                critical_firing_count: 0,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          throw new Error(`Unexpected ${url}`);
        }),
      );

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const view = render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={["/pricing"]}>
            <ThemeProvider>
              <AuthProvider>
                <AppShell>
                  <div>Pricing</div>
                </AppShell>
              </AuthProvider>
            </ThemeProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      const nav = screen.getByRole("navigation", { name: "Main navigation" });
      expect(await within(nav).findByRole("link", { name: "Pricing" })).toBeInTheDocument();
      expect(within(nav).getByText("CONFIGURE")).toBeInTheDocument();
      expect(within(nav).getByRole("link", { name: "Settings" })).toBeInTheDocument();
      if (role === "admin") {
        expect(within(nav).getByRole("link", { name: "API Keys" })).toBeInTheDocument();
        expect(within(nav).getByRole("link", { name: "Users" })).toBeInTheDocument();
        expect(within(nav).getByRole("link", { name: "Audit Log" })).toBeInTheDocument();
      } else {
        expect(within(nav).queryByRole("link", { name: "API Keys" })).not.toBeInTheDocument();
        expect(within(nav).queryByRole("link", { name: "Users" })).not.toBeInTheDocument();
        expect(within(nav).queryByRole("link", { name: "Audit Log" })).not.toBeInTheDocument();
      }
      view.unmount();
    }
  });
});
