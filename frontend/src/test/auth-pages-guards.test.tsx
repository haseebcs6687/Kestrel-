import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { AuthProvider, _resetAuthBootstrapForTests } from "@/app/auth";
import { safeNextPath } from "@/app/redirect";
import { buildRoutes } from "@/app/router";
import { ThemeProvider } from "@/app/theme";
import { clearAccessToken } from "@/lib/api";
import { _resetSessionStateForTests } from "@/lib/api/session";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE_ME = {
  id: "u-1",
  email: "admin@example.com",
  role: "admin",
  is_active: true,
  workspace_id: "ws-1",
  created_at: "2026-12-01T00:00:00Z",
  last_login_at: null,
  workspace: { id: "ws-1", name: "Kestrel Labs", slug: "kestrel-labs" },
};

function renderAppAt(initialEntries: string[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(buildRoutes(false), { initialEntries });
  const view = render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { router, ...view };
}

describe("Route guards, safeNextPath, Login/Register pages, UserMenu, and accessibility", () => {
  beforeEach(() => {
    _resetAuthBootstrapForTests();
    _resetSessionStateForTests();
    clearAccessToken();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("safeNextPath rejects open-redirect vectors and accepts valid local routes", () => {
    expect(safeNextPath("//evil.com")).toBe("/dashboard");
    expect(safeNextPath("https://evil.com")).toBe("/dashboard");
    expect(safeNextPath("/\\evil.com")).toBe("/dashboard");
    expect(safeNextPath("javascript:alert(1)")).toBe("/dashboard");
    expect(safeNextPath("/dashboard\u0007")).toBe("/dashboard");
    expect(safeNextPath("%2f%2fevil.com")).toBe("/dashboard");
    expect(safeNextPath("")).toBe("/dashboard");
    expect(safeNextPath(null)).toBe("/dashboard");
    expect(safeNextPath(123)).toBe("/dashboard");

    expect(safeNextPath("/dashboard")).toBe("/dashboard");
    expect(safeNextPath("/dashboard?range=7d")).toBe("/dashboard?range=7d");
  });

  it("redirects unauthenticated /dashboard -> /login?next=%2Fdashboard and returns to next after login", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) return jsonResponse({ detail: "no" }, 401);
        if (url.endsWith("/api/v1/auth/login")) {
          return jsonResponse({ access_token: "ok_tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) return jsonResponse(SAMPLE_ME);
        if (url.endsWith("/api/v1/alerts/summary")) {
          return jsonResponse({
            firing_count: 0,
            unacknowledged_firing_count: 0,
            critical_firing_count: 0,
          });
        }
        if (url.includes("/api/v1/usage/events")) return jsonResponse([]);
        if (url.includes("/api/v1/analytics/")) return jsonResponse({}, 404);
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const { router } = renderAppAt(["/dashboard"]);
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.search).toBe("?next=%2Fdashboard");
    await waitFor(() => expect(document.title).toBe("Sign in · Kestrel"));

    await user.type(screen.getByLabelText("Email"), "admin@example.com");
    await user.type(screen.getByLabelText("Password"), "ValidPassword123!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Dashboard", level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/dashboard");
    expect(router.state.location.pathname).toBe("/dashboard");
  });

  it("redirects authenticated users from /login and /register to /dashboard, and shows expired notice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) {
          return jsonResponse({ access_token: "tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) return jsonResponse(SAMPLE_ME);
        if (url.endsWith("/api/v1/alerts/summary")) {
          return jsonResponse({
            firing_count: 0,
            unacknowledged_firing_count: 0,
            critical_firing_count: 0,
          });
        }
        if (url.includes("/api/v1/usage/events")) return jsonResponse([]);
        if (url.includes("/api/v1/analytics/")) return jsonResponse({}, 404);
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const { router } = renderAppAt(["/register"]);
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/dashboard");

    // Unauthenticated expired notice
    _resetAuthBootstrapForTests();
    _resetSessionStateForTests();
    clearAccessToken();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ detail: "expired" }, 401)));
    renderAppAt(["/login?reason=expired"]);
    expect(
      await screen.findByText("Your session expired. Please sign in again."),
    ).toBeInTheDocument();
  });

  it("handles LoginPage UX: attributes, show/hide password, pending disable, alert focus, clears password on fail", async () => {
    const user = userEvent.setup();
    let resolveLogin!: (r: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) return Promise.resolve(jsonResponse({}, 401));
        if (url.endsWith("/api/v1/auth/login")) {
          return new Promise<Response>((resolve) => {
            resolveLogin = resolve;
          });
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { container } = renderAppAt(["/login"]);
    const emailInput = await screen.findByLabelText("Email");
    const passwordInput = screen.getByLabelText("Password");
    expect(emailInput).toHaveAttribute("autocomplete", "username");
    expect(passwordInput).toHaveAttribute("autocomplete", "current-password");
    expect(passwordInput).toHaveAttribute("type", "password");

    const toggleBtn = screen.getByRole("button", { name: "Show password" });
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");
    await user.click(toggleBtn);
    expect(passwordInput).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const typedPassword = "WrongPassword_XYZ_123!";
    await user.type(emailInput, "admin@example.com");
    await user.type(passwordInput, typedPassword);
    expect(container.textContent).not.toContain(typedPassword);

    await user.click(screen.getByRole("button", { name: "Sign in" }));
    const pendingBtn = screen.getByRole("button", { name: "Signing in…" });
    expect(pendingBtn).toBeDisabled();

    resolveLogin(jsonResponse({ detail: "Bad creds" }, 401));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Invalid email or password.");
    // Focus moves in an effect, which can run after the alert first appears.
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect((emailInput as HTMLInputElement).value).toBe("admin@example.com");
    expect((passwordInput as HTMLInputElement).value).toBe("");

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("handles RegisterPage auto-login, fallback on failed auto-login, 409/403/422 errors, helper state, and axe", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) return jsonResponse({}, 401);
        if (url.endsWith("/api/v1/auth/register")) {
          return jsonResponse({ detail: "Taken" }, 409);
        }
        return jsonResponse({}, 404);
      }),
    );

    const { container } = renderAppAt(["/register"]);
    const emailInput = await screen.findByLabelText("Email");
    const passwordInput = screen.getByLabelText("Password");
    const workspaceInput = screen.getByLabelText("Workspace name");
    await waitFor(() => expect(document.title).toBe("Create account · Kestrel"));
    expect(passwordInput).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByText("12–128 characters")).toBeInTheDocument();

    // Short password highlights helper cleanly
    await user.type(passwordInput, "short");
    expect(passwordInput).toHaveAttribute("aria-invalid", "true");

    await user.clear(passwordInput);
    await user.type(emailInput, "taken@example.com");
    await user.type(passwordInput, "ValidPassword123!");
    await user.type(workspaceInput, "Kestrel Org");

    const results = await axe(container);
    expect(results).toHaveNoViolations();

    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That email is already registered.");

    // 403 disabled registration
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/api/v1/auth/register")) return jsonResponse({}, 403);
        return jsonResponse({}, 401);
      }),
    );
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Registration is currently disabled.",
    );

    // Register succeeds -> auto-login succeeds
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/register")) {
          return jsonResponse({ ...SAMPLE_ME }, 201);
        }
        if (url.endsWith("/api/v1/auth/login")) {
          return jsonResponse({ access_token: "reg_tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) return jsonResponse(SAMPLE_ME);
        if (url.endsWith("/api/v1/alerts/summary")) {
          return jsonResponse({
            firing_count: 0,
            unacknowledged_firing_count: 0,
            critical_firing_count: 0,
          });
        }
        if (url.includes("/api/v1/usage/events")) return jsonResponse([]);
        if (url.includes("/api/v1/analytics/")) return jsonResponse({}, 404);
        return jsonResponse({}, 401);
      }),
    );
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("heading", { name: "Dashboard", level: 1 })).toBeInTheDocument();
  });

  it("UserMenu displays email/workspace/role, closes on Escape restoring focus, signs out, and passes axe", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) {
          return jsonResponse({ access_token: "ok_tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) return jsonResponse(SAMPLE_ME);
        if (url.endsWith("/api/v1/auth/logout")) return new Response(null, { status: 204 });
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const { router } = renderAppAt(["/dashboard"]);
    const trigger = await screen.findByRole("button", {
      name: "Account menu for admin@example.com",
    });

    await user.click(trigger);
    expect(screen.getByText("Kestrel Labs")).toBeInTheDocument();
    expect(screen.getByText("admin")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();

    // Radix DropdownMenu portals to document.body outside page landmarks; disable region rule for this scan.
    const axeResults = await axe(document.body, {
      rules: { region: { enabled: false } },
    });
    expect(axeResults).toHaveNoViolations();

    // Escape closes and returns focus to trigger
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("menuitem", { name: "Sign out" })).not.toBeInTheDocument(),
    );
    expect(document.activeElement).toBe(trigger);

    // Reopen and sign out -> goes to a plain /login, so the next person to sign in on this
    // browser is not sent to the page the previous user was on.
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.search).toBe("");
  });

  it("handles RegisterPage 422 field errors and fallback notice when auto-login fails", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) return jsonResponse({}, 401);
        if (url.endsWith("/api/v1/auth/register")) {
          return jsonResponse(
            {
              detail: [
                { type: "string_too_short", loc: ["body", "password"], msg: "RAW_PW_ERR" },
                { type: "string_too_short", loc: ["body", "workspace_name"], msg: "RAW_WS_ERR" },
              ],
            },
            422,
          );
        }
        return jsonResponse({}, 401);
      }),
    );

    const { router } = renderAppAt(["/register"]);
    await user.type(await screen.findByLabelText("Email"), "new@example.com");
    await user.type(screen.getByLabelText("Password"), "ValidPassword123!");
    await user.type(screen.getByLabelText("Workspace name"), "Org Name");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Please check the highlighted fields and try again.",
    );
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Workspace name")).toHaveAttribute("aria-invalid", "true");
    expect(document.body.textContent).not.toContain("RAW_PW_ERR");
    expect(document.body.textContent).not.toContain("RAW_WS_ERR");

    // Register 201 followed by failed auto-login redirects to /login with notice
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/register")) return jsonResponse(SAMPLE_ME, 201);
        return jsonResponse({ detail: "login failed" }, 500);
      }),
    );
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Account created. Please sign in.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
  });

  it("offers the read-only demo only when the build enables it, and signs in through it", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith("/api/v1/auth/refresh")) return jsonResponse({ detail: "no" }, 401);
        if (url.endsWith("/api/v1/auth/demo-login")) {
          return jsonResponse({ access_token: "demo_tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({ ...SAMPLE_ME, role: "viewer" });
        }
        return jsonResponse({}, 404);
      }),
    );

    const first = renderAppAt(["/login"]);
    await screen.findByRole("heading", { name: "Sign in" });
    expect(screen.queryByRole("button", { name: "View live demo" })).not.toBeInTheDocument();
    first.unmount();

    vi.stubEnv("VITE_DEMO_LOGIN", "true");
    try {
      const { router } = renderAppAt(["/login"]);
      await user.click(await screen.findByRole("button", { name: "View live demo" }));
      await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard"));
      expect(calls.some((url) => url.endsWith("/api/v1/auth/demo-login"))).toBe(true);
      expect(calls.some((url) => url.endsWith("/api/v1/auth/login"))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("explains the wait when the server is slow to answer the first request", async () => {
    vi.useFakeTimers();
    try {
      // Never answers, and rejects when aborted, the way a real fetch does.
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (_input: RequestInfo | URL, init?: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () =>
                reject(new DOMException("Aborted", "AbortError")),
              );
            }),
        ),
      );
      const hint = /A sleeping server can take up to a minute/;

      renderAppAt(["/login"]);
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(screen.queryByText(hint)).not.toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(2_000));
      expect(screen.getByText(hint)).toBeInTheDocument();
      // Past the old 15 s limit the app is still waiting rather than reporting a failure.
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      expect(screen.queryByText(/Can't reach the server/)).not.toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(screen.getByText(/Can't reach the server/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
