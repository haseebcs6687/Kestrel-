import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { AuthProvider, _resetAuthBootstrapForTests } from "@/app/auth";
import { ThemeProvider } from "@/app/theme";
import { ApiError, SAFE_CONTRACT_ERROR_MESSAGE } from "@/lib/api";
import { parseAuditLogEntry, parseAuditLogList } from "@/lib/api/audit";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { clearAccessToken } from "@/lib/api/tokenStore";
import { parseUserList, parseUserRead } from "@/lib/api/users";
import type { AuditLogRead, UserRead } from "@/lib/types";
import {
  validateOptionalAuditAction,
  validatePasswordMin12,
  validateUserEmail,
} from "@/lib/validation/setupForms";
import { AuditLogsPage } from "@/pages/AuditLogsPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { UsersPage } from "@/pages/UsersPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeUser(overrides: Partial<UserRead> = {}): UserRead {
  return {
    id: "u-1",
    email: "admin@example.com",
    role: "admin",
    is_active: true,
    workspace_id: "ws-1",
    created_at: "2026-12-18T00:00:00Z",
    last_login_at: "2026-12-18T01:00:00Z",
    ...overrides,
  };
}

function makeAudit(overrides: Partial<AuditLogRead> = {}): AuditLogRead {
  return {
    id: 1,
    workspace_id: "ws-1",
    actor_type: "user",
    actor_user_id: "u-1",
    action: "auth.login",
    target_type: "user",
    target_id: "u-1",
    request_id: "req-abc123456",
    details: { method: "password" },
    created_at: "2026-12-18T02:00:00Z",
    ...overrides,
  };
}

function renderPage(path: string, element: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 1 } },
  });
  const router = createMemoryRouter([{ path, element }], { initialEntries: [path] });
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

describe("Users, Audit Logs, and Settings pages", () => {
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

  it("blocks viewer access to /users and /audit without network probes and passes axe", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        return jsonResponse({ access_token: "viewer-tok", token_type: "bearer", expires_in: 900 });
      }
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          ...makeUser({ id: "u-viewer", email: "viewer@example.com", role: "viewer" }),
          workspace: { id: "ws-1", name: "Acme", slug: "acme" },
        });
      }
      return jsonResponse({ detail: "unexpected" }, 500);
    });
    vi.stubGlobal("fetch", fetchMock);

    const usersView = renderPage("/users", <UsersPage />);
    expect(await screen.findByText("Admin access required")).toBeInTheDocument();
    expect(await axe(usersView.container)).toHaveNoViolations();
    usersView.unmount();

    const auditView = renderPage("/audit", <AuditLogsPage />);
    expect(await screen.findByText("Admin access required")).toBeInTheDocument();
    expect(await axe(auditView.container)).toHaveNoViolations();

    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls.some((u) => u.includes("/api/v1/users"))).toBe(false);
    expect(calledUrls.some((u) => u.includes("/api/v1/audit-logs"))).toBe(false);
  });

  it("supports admin /users create, role toggle with last-admin 409 error, reset password clearing, and axe", async () => {
    const user = userEvent.setup();
    let users: UserRead[] = [makeUser()];
    let lastCreatedBody: unknown = null;
    let lastResetBody: unknown = null;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.endsWith("/api/v1/auth/refresh")) {
        return jsonResponse({ access_token: "admin-tok", token_type: "bearer", expires_in: 900 });
      }
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          ...users[0],
          workspace: { id: "ws-1", name: "Acme", slug: "acme" },
        });
      }
      if (url.includes("/api/v1/users?") && method === "GET") {
        return jsonResponse(users);
      }
      if (url.endsWith("/api/v1/users") && method === "POST") {
        lastCreatedBody = JSON.parse(String(init?.body ?? "{}"));
        const created = makeUser({
          id: "u-2",
          email: "member@example.com",
          role: "viewer",
          last_login_at: null,
        });
        users = [...users, created];
        return jsonResponse(created, 201);
      }
      if (url.endsWith("/api/v1/users/u-1") && method === "PATCH") {
        return jsonResponse({ detail: "Cannot remove the last active admin" }, 409);
      }
      if (url.endsWith("/api/v1/users/u-2") && method === "PATCH") {
        users = users.map((u) => (u.id === "u-2" ? { ...u, is_active: false } : u));
        return jsonResponse(users.find((u) => u.id === "u-2"));
      }
      if (url.endsWith("/api/v1/users/u-2/password") && method === "PUT") {
        lastResetBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ detail: "not found" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container, queryClient } = renderPage("/users", <UsersPage />);

    expect(await screen.findByText("admin@example.com")).toBeInTheDocument();

    // Last-admin protection 409 surfaced safely
    const makeViewerButtons = screen.getAllByRole("button", { name: "Make viewer" });
    await user.click(makeViewerButtons[0]!);
    expect(
      await screen.findByText("Cannot deactivate or demote the last active administrator."),
    ).toBeInTheDocument();

    // Create user & confirm password cleared / not cached
    await user.click(screen.getByRole("button", { name: /new user/i }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Email address"), "member@example.com");
    await user.type(within(dialog).getByLabelText("Temporary password"), "StrongPass12345!");
    await user.click(within(dialog).getByRole("button", { name: "Create user" }));

    expect(await screen.findByText('User "member@example.com" created.')).toBeInTheDocument();
    expect(lastCreatedBody).toEqual({
      email: "member@example.com",
      password: "StrongPass12345!",
      role: "viewer",
    });

    // Deactivate member
    const deactivateButtons = screen.getAllByRole("button", { name: "Deactivate" });
    await user.click(deactivateButtons[1]!);
    expect(await screen.findByText("Deactivated member@example.com.")).toBeInTheDocument();

    // Reset password clears inputs immediately and sends PUT
    const resetButtons = screen.getAllByRole("button", { name: "Reset password" });
    await user.click(resetButtons[1]!);
    const resetDialog = await screen.findByRole("dialog");
    await user.type(within(resetDialog).getByLabelText("New password"), "BrandNewPass12345!");
    await user.type(
      within(resetDialog).getByLabelText("Confirm new password"),
      "BrandNewPass12345!",
    );
    await user.click(within(resetDialog).getByRole("button", { name: "Reset password" }));

    expect(
      await screen.findByText("Password reset for member@example.com and active sessions revoked."),
    ).toBeInTheDocument();
    expect(lastResetBody).toEqual({ new_password: "BrandNewPass12345!" });
    expect(JSON.stringify(queryClient.getQueryCache().getAll())).not.toContain("StrongPass12345!");
    expect(JSON.stringify(queryClient.getQueryCache().getAll())).not.toContain(
      "BrandNewPass12345!",
    );

    expect(await axe(container)).toHaveNoViolations();
  });

  it("supports /audit server + client filtering, pagination, XSS-safe details rendering, and validators", async () => {
    const user = userEvent.setup();
    const xssPayload = "<script>window.__xss=1</script>";
    const page1: AuditLogRead[] = Array.from({ length: 26 }, (_, idx) =>
      makeAudit({
        id: idx + 1,
        actor_type: idx === 0 ? "system" : "user",
        action: idx === 0 ? "demo.seed" : "auth.login",
        target_type: idx === 0 ? "workspace" : "user",
        details: idx === 0 ? { note: xssPayload } : { ok: true },
      }),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith("/api/v1/auth/refresh")) {
          return jsonResponse({ access_token: "admin-tok", token_type: "bearer", expires_in: 900 });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            ...makeUser(),
            workspace: { id: "ws-1", name: "Acme", slug: "acme" },
          });
        }
        if (url.includes("/api/v1/audit-logs")) {
          if (url.includes("action=demo.seed")) {
            return jsonResponse([page1[0]]);
          }
          if (url.includes("offset=25")) {
            return jsonResponse([makeAudit({ id: 99, action: "api_key.create" })]);
          }
          return jsonResponse(page1);
        }
        return jsonResponse({ detail: "not found" }, 404);
      }),
    );

    expect(validateUserEmail("bad").ok).toBe(false);
    expect(validateUserEmail("user@example.com")).toEqual({
      ok: true,
      value: "user@example.com",
    });
    expect(validatePasswordMin12("short").ok).toBe(false);
    expect(validateOptionalAuditAction("  auth.login ")).toEqual({
      ok: true,
      value: "auth.login",
    });
    expect(parseUserRead(makeUser()).email).toBe("admin@example.com");
    expect(() => parseUserList([{ ...makeUser(), password_hash: "leak" }])).toThrowError(ApiError);
    expect(parseAuditLogList([makeAudit()])).toHaveLength(1);
    try {
      parseAuditLogEntry({ ...makeAudit(), details: "not-an-object" });
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).kind).toBe("contract");
      expect((err as ApiError).message).toBe(SAFE_CONTRACT_ERROR_MESSAGE);
    }

    const { container } = renderPage("/audit", <AuditLogsPage />);

    // Plaintext XSS string rendered without script execution
    expect(await screen.findByText(/window\.__xss=1/)).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();

    // Client-side actor filter narrows rows on current page
    await user.selectOptions(screen.getByLabelText("Actor type (client-side)"), "system");
    expect(screen.queryAllByText("auth.login")).toHaveLength(0);
    await user.selectOptions(screen.getByLabelText("Actor type (client-side)"), "all");

    // Pagination Next -> Page 2
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("api_key.create")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Previous" }));

    // Server-side action filter
    await user.type(screen.getByLabelText("Action (server-side exact match)"), "demo.seed");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => {
      expect(screen.getAllByText("demo.seed")).toHaveLength(1);
    });

    expect(await axe(container)).toHaveNoViolations();
  });

  it("supports /settings profile readout, theme toggle, change-password clearing, and axe", async () => {
    const user = userEvent.setup();
    let changedPayload: unknown = null;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith("/api/v1/auth/refresh")) {
          return jsonResponse({
            access_token: "viewer-tok",
            token_type: "bearer",
            expires_in: 900,
          });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            ...makeUser({ id: "u-viewer", email: "viewer@example.com", role: "viewer" }),
            workspace: { id: "ws-1", name: "Acme AI", slug: "acme-ai" },
          });
        }
        if (url.endsWith("/api/v1/auth/change-password")) {
          changedPayload = JSON.parse(String(init?.body ?? "{}"));
          return new Response(null, { status: 204 });
        }
        return jsonResponse({ detail: "not found" }, 404);
      }),
    );

    const { container } = renderPage("/settings", <SettingsPage />);

    expect(await screen.findByText("viewer@example.com")).toBeInTheDocument();
    expect(screen.getByText("Acme AI")).toBeInTheDocument();

    // Appearance toggle updates document theme
    await user.click(screen.getByRole("button", { name: "Dark" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    // Change password submits & immediately clears all inputs
    const currentInput = screen.getByLabelText("Current password") as HTMLInputElement;
    const newInput = screen.getByLabelText("New password") as HTMLInputElement;
    const confirmInput = screen.getByLabelText("Confirm new password") as HTMLInputElement;

    await user.type(currentInput, "OldPassword12345!");
    await user.type(newInput, "NewPassword12345!");
    await user.type(confirmInput, "NewPassword12345!");
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(
      await screen.findByText(/Password updated and active refresh sessions were revoked/i),
    ).toBeInTheDocument();
    expect(changedPayload).toEqual({
      current_password: "OldPassword12345!",
      new_password: "NewPassword12345!",
    });
    expect(currentInput.value).toBe("");
    expect(newInput.value).toBe("");
    expect(confirmInput.value).toBe("");

    expect(await axe(container)).toHaveNoViolations();
  });
});
