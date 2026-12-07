import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { AuthProvider, _resetAuthBootstrapForTests } from "@/app/auth";
import { ThemeProvider } from "@/app/theme";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { clearAccessToken } from "@/lib/api/tokenStore";
import { ApiKeysPage } from "@/pages/ApiKeysPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeAuthFetch(role: "admin" | "viewer" = "admin") {
  return (url: string): Response | null => {
    if (url.endsWith("/api/v1/auth/refresh")) {
      return jsonResponse({ access_token: "tok-api-keys", token_type: "bearer", expires_in: 900 });
    }
    if (url.endsWith("/api/v1/auth/me")) {
      return jsonResponse({
        id: "u-1",
        email: `${role}@example.com`,
        role,
        is_active: true,
        workspace_id: "ws-1",
        created_at: "2026-12-01T00:00:00Z",
        last_login_at: null,
        workspace: { id: "ws-1", name: "Acme AI", slug: "acme-ai" },
      });
    }
    return null;
  };
}

function renderApiKeysPage() {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/api-keys"]}>
        <ThemeProvider>
          <AuthProvider>
            <ApiKeysPage />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { qc, ...view };
}

describe("ApiKeysPage lifecycle, secret hygiene, RBAC, and accessibility", () => {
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
    const errors = consoleErrorSpy.mock.calls;
    const warnings = consoleWarnSpy.mock.calls;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("blocks viewer access without issuing any /api/v1/api-keys network requests and passes axe", async () => {
    const apiKeyRequests: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authResp = makeAuthFetch("viewer")(url);
        if (authResp) return authResp;
        if (url.includes("/api/v1/api-keys")) {
          apiKeyRequests.push(url);
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const { container } = renderApiKeysPage();
    expect(await screen.findByText("Admin access required")).toBeInTheDocument();
    expect(apiKeyRequests).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Create API key" })).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("creates a key, reveals secret once without persisting in cache/storage, copies cleanly, and revokes", async () => {
    const user = userEvent.setup();
    const secretPlaintext = "kst_test_live_secret_only_once_1234567890";
    let keyRevoked = false;
    let keyCreated = false;
    const clipboardSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: clipboardSpy },
      configurable: true,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const authResp = makeAuthFetch("admin")(url);
        if (authResp) return authResp;

        if (url.endsWith("/api/v1/api-keys") && (!init?.method || init.method === "GET")) {
          if (!keyCreated) {
            return jsonResponse([]);
          }
          return jsonResponse([
            {
              id: "k-new",
              name: "prod-gateway",
              key_prefix: "kst_test_liv",
              created_at: "2026-12-07T10:00:00Z",
              last_used_at: null,
              revoked_at: keyRevoked ? "2026-12-07T10:05:00Z" : null,
              created_by_user_id: "u-1",
            },
          ]);
        }
        if (url.endsWith("/api/v1/api-keys") && init?.method === "POST") {
          keyCreated = true;
          return jsonResponse(
            {
              id: "k-new",
              name: "prod-gateway",
              key_prefix: "kst_test_liv",
              key: secretPlaintext,
              created_at: "2026-12-07T10:00:00Z",
            },
            201,
          );
        }
        if (url.endsWith("/api/v1/api-keys/k-new/revoke") && init?.method === "POST") {
          keyRevoked = true;
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const { container, qc } = renderApiKeysPage();
    expect(await screen.findByText("No API keys yet")).toBeInTheDocument();

    // Open Create modal and confirm focus + counter + client validation
    await user.click(screen.getAllByRole("button", { name: "Create API key" })[0]!);
    const input = await screen.findByLabelText("Key name");
    await waitFor(() => expect(input).toHaveFocus());
    expect(screen.getByTestId("api-key-name-counter")).toHaveTextContent("0 / 120");

    await user.click(screen.getByRole("button", { name: "Create key" }));
    expect(await screen.findByText("API key name is required.")).toBeInTheDocument();

    await user.type(input, "prod-gateway");
    expect(screen.getByTestId("api-key-name-counter")).toHaveTextContent("12 / 120");
    await user.keyboard("{Enter}");

    // Reveal-once dialog shows secret and supports clipboard copy + live announcement
    const revealedInput = await screen.findByTestId("revealed-api-key");
    expect(revealedInput).toHaveValue(secretPlaintext);
    expect(await axe(document.body)).toHaveNoViolations();

    await user.click(screen.getByRole("button", { name: "Copy key" }));
    expect(clipboardSpy).toHaveBeenCalledWith(secretPlaintext);
    expect(await screen.findByText("API key copied to clipboard.")).toBeInTheDocument();

    // Closing reveal dialog removes secret from DOM, Query/Mutation cache, and all storage
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByTestId("revealed-api-key")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(secretPlaintext);
    expect(
      JSON.stringify(
        qc
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
      ),
    ).not.toContain(secretPlaintext);
    expect(
      JSON.stringify(
        qc
          .getMutationCache()
          .getAll()
          .map((m) => m.state.data),
      ),
    ).not.toContain(secretPlaintext);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    // Table lists active key + supports AlertDialog revoke
    expect(await screen.findByText("prod-gateway")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Revoke" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Revoke" }));
    await user.click(screen.getByRole("button", { name: "Revoke key" }));
    await waitFor(() => expect(screen.getAllByText(/Revoked/).length).toBeGreaterThanOrEqual(1));
    expect(await axe(container)).toHaveNoViolations();
  }, 15_000);

  it("surfaces 409 limit message, clipboard failure fallback, and escapes XSS key names", async () => {
    const user = userEvent.setup();
    const xssKeyName = '<img src=x onerror="alert(1)">';
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });

    let postCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const authResp = makeAuthFetch("admin")(url);
        if (authResp) return authResp;
        if (url.endsWith("/api/v1/api-keys") && (!init?.method || init.method === "GET")) {
          return jsonResponse([
            {
              id: "k-xss",
              name: xssKeyName,
              key_prefix: "kst_xss12345",
              created_at: "2026-12-07T09:00:00Z",
              last_used_at: "2026-12-07T09:10:00Z",
              revoked_at: null,
              created_by_user_id: "u-1",
            },
          ]);
        }
        if (url.endsWith("/api/v1/api-keys") && init?.method === "POST") {
          postCount += 1;
          if (postCount === 1) {
            return jsonResponse({ detail: "Max 20 keys" }, 409);
          }
          return jsonResponse(
            {
              id: "k-2",
              name: "second-key",
              key_prefix: "kst_second12",
              key: "kst_second12_secret",
              created_at: "2026-12-07T09:15:00Z",
            },
            201,
          );
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const { container } = renderApiKeysPage();
    expect(await screen.findByText(xssKeyName)).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Create API key" }));
    await user.type(await screen.findByLabelText("Key name"), "too-many");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    expect(await screen.findByText(/Maximum of 20 active API keys reached/i)).toBeInTheDocument();

    // Retry succeeds -> clipboard denied shows fallback, Escape closes clearing key
    await user.click(screen.getByRole("button", { name: "Create key" }));
    expect(await screen.findByTestId("revealed-api-key")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy key" }));
    expect(
      await screen.findByText("Clipboard unavailable — select and copy the key manually."),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("revealed-api-key")).not.toBeInTheDocument();
  });
});
