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
import { ApiError, SAFE_CONTRACT_ERROR_MESSAGE } from "@/lib/api";
import {
  parseProviderConnection,
  parseProviderConnectionList,
  parseProviderHealthCheck,
  parseProviderHealthCheckList,
} from "@/lib/api/providers";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { clearAccessToken } from "@/lib/api/tokenStore";
import type { ProviderConnectionRead, ProviderHealthCheckRead } from "@/lib/types";
import {
  validateProviderBaseUrl,
  validateProviderConnectionName,
} from "@/lib/validation/setupForms";
import { ProvidersPage } from "@/pages/ProvidersPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeProvider(overrides: Partial<ProviderConnectionRead> = {}): ProviderConnectionRead {
  return {
    id: "prov-1",
    name: "Groq Production",
    provider_type: "openai_compatible",
    base_url: "https://api.groq.com/openai/v1",
    default_model: "llama-3.3-70b-versatile",
    has_api_key: true,
    is_enabled: true,
    created_by_user_id: "u-1",
    created_at: "2026-12-18T00:00:00Z",
    updated_at: "2026-12-18T00:00:00Z",
    latest_status: "healthy",
    last_checked_at: "2026-12-18T01:00:00Z",
    latest_latency_ms: 142,
    latest_error_type: null,
    ...overrides,
  };
}

function makeCheck(overrides: Partial<ProviderHealthCheckRead> = {}): ProviderHealthCheckRead {
  return {
    id: "chk-1",
    provider_connection_id: "prov-1",
    status: "healthy",
    latency_ms: 142,
    error_type: null,
    checked_at: "2026-12-18T01:00:00Z",
    ...overrides,
  };
}

function renderProvidersPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 1 } },
  });
  const router = createMemoryRouter([{ path: "/providers", element: <ProvidersPage /> }], {
    initialEntries: ["/providers"],
  });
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

describe("Providers page, validators, RBAC, secret hygiene, and accessibility", () => {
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(errors).toEqual([]);
    expect(warns).toEqual([]);
  });

  it("validates provider responses safely and rejects secret field leaks or invalid status", () => {
    const ok = parseProviderConnection(makeProvider());
    expect(ok.latest_status).toBe("healthy");
    expect(
      parseProviderConnectionList([makeProvider({ latest_status: "unchecked" })]),
    ).toHaveLength(1);
    expect(parseProviderHealthCheck(makeCheck())).toMatchObject({ status: "healthy" });
    expect(parseProviderHealthCheckList([makeCheck({ status: "degraded" })])).toHaveLength(1);

    const assertContractFail = (fn: () => unknown) => {
      try {
        fn();
        throw new Error("Expected contract failure");
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError);
        const apiErr = err as ApiError;
        expect(apiErr.kind).toBe("contract");
        expect(apiErr.message).toBe(SAFE_CONTRACT_ERROR_MESSAGE);
      }
    };

    assertContractFail(() => parseProviderConnection({ ...makeProvider(), api_key: "leaked" }));
    assertContractFail(() =>
      parseProviderConnection({ ...makeProvider(), encrypted_api_key: "leaked" }),
    );
    assertContractFail(() =>
      parseProviderConnection({ ...makeProvider(), latest_status: "unknown_state" }),
    );
    assertContractFail(() => parseProviderHealthCheck({ ...makeCheck(), status: "down" }));

    expect(validateProviderConnectionName("   ").ok).toBe(false);
    expect(validateProviderBaseUrl("", true).ok).toBe(false);
    expect(validateProviderBaseUrl("", false)).toEqual({ ok: true, value: null });
    expect(validateProviderBaseUrl("https://user:pass@example.com/v1", true).ok).toBe(false);
    expect(validateProviderBaseUrl("http://127.0.0.1:11434", true)).toEqual({
      ok: true,
      value: "http://127.0.0.1:11434",
    });
  });

  it("allows viewer read-only access with health history and hides admin mutation buttons", async () => {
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
            email: "viewer@example.com",
            role: "viewer",
            is_active: true,
            workspace_id: "ws-1",
            created_at: "2026-12-01T00:00:00Z",
            last_login_at: null,
            workspace: { id: "ws-1", name: "Acme", slug: "acme" },
          });
        }
        if (url.endsWith("/api/v1/providers")) {
          return jsonResponse([
            makeProvider({ latest_status: "healthy" }),
            makeProvider({
              id: "prov-2",
              name: "Local Ollama",
              provider_type: "ollama",
              base_url: "http://127.0.0.1:11434",
              has_api_key: false,
              latest_status: "degraded",
              latest_error_type: "model_not_found",
              latest_latency_ms: 18,
            }),
          ]);
        }
        if (url.includes("/api/v1/providers/prov-1/health")) {
          return jsonResponse([makeCheck()]);
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const view = renderProvidersPage();
    expect(await screen.findByText("Groq Production")).toBeInTheDocument();
    expect(screen.getByText("Configured")).toBeInTheDocument();
    expect(screen.getByText("None")).toBeInTheDocument();
    expect(screen.getByText("Healthy")).toBeInTheDocument();
    expect(screen.getByText("Degraded")).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: "Add provider" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Run check" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();

    const historyButtons = screen.getAllByRole("button", { name: "History" });
    await user.click(historyButtons[0]!);
    expect(await screen.findByText("Groq Production — Health check history")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Close" })[0]!);

    expect(await axe(view.container)).toHaveNoViolations();
  }, 15_000);

  it("supports admin create with immediate key clearing, check, toggle, delete, and empty state", async () => {
    const user = userEvent.setup();
    let store: ProviderConnectionRead[] = [];
    const submittedKey = "kestrel-dummy-secret-ui-never-kept";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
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
        if (url.endsWith("/api/v1/providers") && method === "GET") {
          return jsonResponse(store);
        }
        if (url.endsWith("/api/v1/providers") && method === "POST") {
          const created = makeProvider({
            id: "prov-created",
            name: "Gemini Flash",
            provider_type: "gemini",
            base_url: "https://generativelanguage.googleapis.com",
            default_model: "gemini-2.5-flash",
            has_api_key: true,
            latest_status: "unchecked",
            last_checked_at: null,
            latest_latency_ms: null,
          });
          store = [created];
          return jsonResponse(created, 201);
        }
        if (url.endsWith("/api/v1/providers/prov-created/check") && method === "POST") {
          store = [
            makeProvider({
              id: "prov-created",
              name: "Gemini Flash",
              provider_type: "gemini",
              base_url: "https://generativelanguage.googleapis.com",
              default_model: "gemini-2.5-flash",
              has_api_key: true,
              latest_status: "unhealthy",
              latest_error_type: "timeout",
              latest_latency_ms: 5000,
            }),
          ];
          return jsonResponse(
            makeCheck({
              provider_connection_id: "prov-created",
              status: "unhealthy",
              error_type: "timeout",
              latency_ms: 5000,
            }),
          );
        }
        if (url.endsWith("/api/v1/providers/prov-created") && method === "PATCH") {
          store = store.map((row) => ({ ...row, is_enabled: false }));
          return jsonResponse(store[0]);
        }
        if (url.endsWith("/api/v1/providers/prov-created") && method === "DELETE") {
          store = [];
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const view = renderProvidersPage();
    expect(await screen.findByText("No provider connections configured")).toBeInTheDocument();

    // Open Add provider dialog, submit secret, verify input clears and never persists in storage/cache
    await user.click(screen.getByRole("button", { name: "Add provider" }));
    await user.type(screen.getByLabelText("Connection name"), "Gemini Flash");
    await user.selectOptions(screen.getByLabelText("Provider type"), "gemini");
    await user.type(screen.getByLabelText("Default model (optional)"), "gemini-2.5-flash");
    await user.type(screen.getByLabelText("API key (optional for Ollama)"), submittedKey);
    await user.click(screen.getByRole("button", { name: "Create provider" }));

    expect(await screen.findByText("Gemini Flash")).toBeInTheDocument();
    expect(screen.getByText("Unchecked")).toBeInTheDocument();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(JSON.stringify(view.queryClient.getQueryCache().getAll())).not.toContain(submittedKey);

    // Run check -> updates status to Unhealthy
    await user.click(screen.getByRole("button", { name: "Run check" }));
    expect(await screen.findByText("Unhealthy")).toBeInTheDocument();
    expect(screen.getByText("timeout")).toBeInTheDocument();

    // Toggle disabled
    await user.click(screen.getByRole("button", { name: "Disable" }));
    expect(await screen.findByText("Disabled")).toBeInTheDocument();

    // Delete via AlertDialog
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Delete provider" }));
    await waitFor(() =>
      expect(screen.getByText("No provider connections configured")).toBeInTheDocument(),
    );
  }, 15_000);

  it("renders safe error state and recovers on Retry, and keeps ProvidersPage lazy", async () => {
    const user = userEvent.setup();
    let calls = 0;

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
        if (url.endsWith("/api/v1/providers")) {
          calls += 1;
          if (calls <= 2) {
            return jsonResponse({ detail: "secret trace" }, 500);
          }
          return jsonResponse([]);
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    renderProvidersPage();
    expect(
      await screen.findByText("Something went wrong on our side. Please try again."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No provider connections configured")).toBeInTheDocument();

    const routerSource = fs.readFileSync(
      path.resolve(import.meta.dirname, "..", "app", "router.tsx"),
      "utf8",
    );
    expect(routerSource).toContain('import("@/pages/ProvidersPage")');
  });
});
