import fs from "node:fs";
import path from "node:path";
import { StrictMode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, _resetAuthBootstrapForTests, useAuth } from "@/app/auth";
import { RequireAuth } from "@/components/auth/RouteGuards";
import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE, clearAccessToken, getAccessToken } from "@/lib/api";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { SIDEBAR_STORAGE_KEY, THEME_STORAGE_KEY } from "@/lib/storage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE_ME = {
  id: "u-1",
  email: "operator@example.com",
  role: "admin",
  is_active: true,
  workspace_id: "ws-1",
  created_at: "2026-12-01T00:00:00Z",
  last_login_at: null,
  workspace: { id: "ws-1", name: "Acme AI", slug: "acme-ai" },
};

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) results.push(full);
  }
  return results;
}

describe("AuthProvider, storage safety, query cache, and console silence", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    _resetAuthBootstrapForTests();
    _resetSessionStateForTests();
    clearAccessToken();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("bootstraps exactly once under React.StrictMode and loads user/workspace", async () => {
    let refreshCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) {
          refreshCalls += 1;
          return jsonResponse({ access_token: "boot_tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse(SAMPLE_ME);
        }
        throw new Error(`Unexpected URL ${url}`);
      }),
    );

    function Probe() {
      const { status, user, workspace } = useAuth();
      return (
        <div>
          <span data-testid="status">{status}</span>
          <span>{user?.email}</span>
          <span>{workspace?.name}</span>
        </div>
      );
    }

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <StrictMode>
        <QueryClientProvider client={qc}>
          <AuthProvider>
            <Probe />
          </AuthProvider>
        </QueryClientProvider>
      </StrictMode>,
    );

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authenticated"));
    expect(screen.getByText("operator@example.com")).toBeInTheDocument();
    expect(screen.getByText("Acme AI")).toBeInTheDocument();
    expect(refreshCalls).toBe(1);
  });

  it("shows unavailable state with working Retry when refresh network fails", async () => {
    const user = userEvent.setup();
    let attempt = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) {
          attempt += 1;
          if (attempt === 1) throw new TypeError("down");
          return jsonResponse({
            access_token: "recovered_tok",
            token_type: "bearer",
            expires_in: 900,
          });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse(SAMPLE_ME);
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/dashboard"]}>
          <AuthProvider>
            <RequireAuth />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/can't reach the server/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.queryByText(/can't reach the server/i)).not.toBeInTheDocument(),
    );
  });

  it("clears query cache on login/logout, handles failed logout safely, writes zero token/password to storage or console", async () => {
    const secretPassword = "SuperSecretPassword12345!";
    const secretToken = "tok_sensitive_jwt_value";

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    let logoutCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/refresh")) {
          return jsonResponse({ detail: "none" }, 401);
        }
        if (url.endsWith("/api/v1/auth/login")) {
          return jsonResponse({ access_token: secretToken, token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse(SAMPLE_ME);
        }
        if (url.endsWith("/api/v1/auth/logout")) {
          logoutCalls += 1;
          expect(new Headers(init?.headers).get(CSRF_HEADER_NAME)).toBe(CSRF_HEADER_VALUE);
          throw new TypeError("network failure during logout");
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const clearSpy = vi.spyOn(qc, "clear");

    function ActionsProbe() {
      const auth = useAuth();
      return (
        <div>
          <span data-testid="auth-status">{auth.status}</span>
          <button
            type="button"
            onClick={() => void auth.login("operator@example.com", secretPassword)}
          >
            DoLogin
          </button>
          <button type="button" onClick={() => void auth.logout()}>
            DoLogout
          </button>
        </div>
      );
    }

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <ActionsProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("auth-status")).toHaveTextContent("unauthenticated"),
    );
    await user.click(screen.getByRole("button", { name: "DoLogin" }));
    await waitFor(() =>
      expect(screen.getByTestId("auth-status")).toHaveTextContent("authenticated"),
    );
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBe(secretToken);

    await user.click(screen.getByRole("button", { name: "DoLogout" }));
    await waitFor(() =>
      expect(screen.getByTestId("auth-status")).toHaveTextContent("unauthenticated"),
    );
    expect(logoutCalls).toBe(1);
    expect(clearSpy).toHaveBeenCalledTimes(2);
    expect(getAccessToken()).toBeNull();

    // Browser storage contains no token/password and only allowed keys
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i) ?? "";
      expect([THEME_STORAGE_KEY, SIDEBAR_STORAGE_KEY]).toContain(key);
      const val = window.localStorage.getItem(key) ?? "";
      expect(val).not.toContain(secretToken);
      expect(val).not.toContain(secretPassword);
    }
    expect(window.sessionStorage.length).toBe(0);

    // Console never logged secrets
    for (const spy of [logSpy, warnSpy, errSpy, infoSpy]) {
      for (const args of spy.mock.calls) {
        const joined = JSON.stringify(args);
        expect(joined).not.toContain(secretToken);
        expect(joined).not.toContain(secretPassword);
      }
    }
  });

  it("forbids browser storage and cookie globals outside src/lib/storage.ts and test files", () => {
    const srcRoot = path.resolve(import.meta.dirname, "..");
    const files = collectSourceFiles(srcRoot);
    const forbiddenPattern = /\b(localStorage|sessionStorage|indexedDB|document\.cookie)\b/g;
    const violations: string[] = [];

    for (const file of files) {
      const normalized = file.replace(/\\/g, "/");
      if (normalized.endsWith("/lib/storage.ts") || /\.test\.(ts|tsx)$/.test(normalized)) {
        continue;
      }
      const content = fs.readFileSync(file, "utf8");
      const matches = content.match(forbiddenPattern);
      if (matches) {
        violations.push(`${path.relative(srcRoot, file)}: ${matches.join(", ")}`);
      }
    }

    expect(violations).toEqual([]);
  });
});
