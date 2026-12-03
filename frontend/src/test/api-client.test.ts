import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  RefreshUnavailableError,
  apiFetch,
  clearAccessToken,
  getAccessToken,
  logoutRequest,
  refreshSession,
  setAccessToken,
  setSessionExpiredHandler,
} from "@/lib/api";
import { _resetSessionStateForTests } from "@/lib/api/session";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("API client and single-flight session refresh", () => {
  beforeEach(() => {
    _resetSessionStateForTests();
    clearAccessToken();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("attaches Bearer token on API calls and X-Kestrel-Client only on refresh/logout", async () => {
    setAccessToken("tok_secret_value");
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url).not.toContain("tok_secret_value");
      const headers = new Headers(init?.headers);
      if (url.endsWith("/api/v1/auth/me")) {
        expect(headers.get("Authorization")).toBe("Bearer tok_secret_value");
        expect(headers.get(CSRF_HEADER_NAME)).toBeNull();
        return jsonResponse({ ok: true });
      }
      if (url.endsWith("/api/v1/auth/refresh")) {
        expect(headers.get(CSRF_HEADER_NAME)).toBe(CSRF_HEADER_VALUE);
        return jsonResponse({ access_token: "tok_next", token_type: "bearer", expires_in: 900 });
      }
      if (url.endsWith("/api/v1/auth/logout")) {
        expect(headers.get(CSRF_HEADER_NAME)).toBe(CSRF_HEADER_VALUE);
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected URL ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const me = await apiFetch<{ ok: boolean }>("/api/v1/auth/me");
    expect(me.ok).toBe(true);
    expect(await refreshSession()).toBe("tok_next");
    await logoutRequest();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("handles 204, non-JSON errors, 422 fieldErrors, and never exposes raw server text", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response("<html>Gateway Error RAW_SQL</html>", { status: 502 }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            detail: [
              { type: "string_too_short", loc: ["body", "password"], msg: "Min 12 chars" },
              { type: "value_error", loc: ["body", "email"], msg: "Invalid email" },
            ],
          },
          422,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ detail: "RAW_SECRET_INTERNAL_ERROR" }, 500));
    vi.stubGlobal("fetch", fetchMock);

    const empty = await apiFetch<void>("/api/v1/items/1", { method: "DELETE" });
    expect(empty).toBeUndefined();

    await expect(apiFetch("/api/v1/other")).rejects.toMatchObject({
      status: 502,
      kind: "http",
      message: "Something went wrong on our side. Please try again.",
    });

    try {
      await apiFetch("/api/v1/auth/register", { method: "POST", body: {} });
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as ApiError;
      expect(apiErr.status).toBe(422);
      expect(apiErr.fieldErrors).toEqual({
        password: "Min 12 chars",
        email: "Invalid email",
      });
    }

    try {
      await apiFetch("/api/v1/explode");
    } catch (err) {
      const apiErr = err as ApiError;
      expect(apiErr.message).not.toContain("RAW_SECRET_INTERNAL_ERROR");
    }
  });

  it("handles network failures and request timeouts cleanly", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(apiFetch("/api/v1/ping")).rejects.toMatchObject({
      status: null,
      kind: "network",
      message: "Can't reach the server. Check your connection and try again.",
    });

    vi.useFakeTimers();
    const abortFetch = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    vi.stubGlobal("fetch", abortFetch);

    const pending = apiFetch("/api/v1/slow");
    const caught = pending.catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(15_001);
    const err = await caught;
    expect(err).toMatchObject({
      kind: "network",
      message: "Can't reach the server. Check your connection and try again.",
    });
  });

  it("retries once after 401 refresh, deduplicates 5 concurrent 401s into 1 refresh, and skips auth endpoints", async () => {
    setAccessToken("old_tok");
    let refreshCount = 0;
    let meCalls = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const authHeader = new Headers(init?.headers).get("Authorization");
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCount += 1;
        await Promise.resolve();
        return jsonResponse({ access_token: "fresh_tok", token_type: "bearer", expires_in: 900 });
      }
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse({ detail: "Bad creds" }, 401);
      }
      if (url.endsWith("/api/v1/data")) {
        meCalls += 1;
        if (authHeader === "Bearer old_tok") {
          return jsonResponse({ detail: "Expired" }, 401);
        }
        expect(authHeader).toBe("Bearer fresh_tok");
        return jsonResponse({ call: meCalls });
      }
      throw new Error(`Unexpected URL ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    // 5 concurrent 401s must trigger ONLY ONE /auth/refresh
    const results = await Promise.all([
      apiFetch<{ call: number }>("/api/v1/data"),
      apiFetch<{ call: number }>("/api/v1/data"),
      apiFetch<{ call: number }>("/api/v1/data"),
      apiFetch<{ call: number }>("/api/v1/data"),
      apiFetch<{ call: number }>("/api/v1/data"),
    ]);
    expect(results).toHaveLength(5);
    expect(refreshCount).toBe(1);
    expect(meCalls).toBe(10); // 5 initial 401s + 5 retries

    // Auth endpoints never trigger refresh-and-retry
    await expect(
      apiFetch("/api/v1/auth/login", { method: "POST", body: {}, auth: false }),
    ).rejects.toMatchObject({ status: 401, message: "Invalid email or password." });
    expect(refreshCount).toBe(1);
  });

  it("marks session expired when refresh returns 401 and does not retry 500s", async () => {
    setAccessToken("stale");
    const onExpired = vi.fn();
    setSessionExpiredHandler(onExpired);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/refresh")) {
        return jsonResponse({ detail: "Revoked" }, 401);
      }
      if (url.endsWith("/api/v1/protected")) {
        return jsonResponse({ detail: "Unauthorized" }, 401);
      }
      if (url.endsWith("/api/v1/server-down")) {
        return jsonResponse({ detail: "Boom" }, 500);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiFetch("/api/v1/protected")).rejects.toMatchObject({ status: 401 });
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();

    await expect(apiFetch("/api/v1/server-down")).rejects.toMatchObject({ status: 500 });
    expect(fetchMock).toHaveBeenCalledTimes(3); // /protected + /refresh + single /server-down (no retry)
  });

  it("deduplicates refreshSession, clears slot, keeps token on network error, and uses navigator.locks when present", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      return jsonResponse({ access_token: `tok_${calls}`, token_type: "bearer", expires_in: 900 });
    });
    vi.stubGlobal("fetch", fetchMock);

    // Without Web Locks
    const originalLocks = navigator.locks;
    Object.defineProperty(navigator, "locks", { value: undefined, configurable: true });
    const [a, b] = await Promise.all([refreshSession(), refreshSession()]);
    expect(a).toBe("tok_1");
    expect(b).toBe("tok_1");
    expect(calls).toBe(1);

    // Slot cleared after settling
    expect(await refreshSession()).toBe("tok_2");
    expect(calls).toBe(2);

    // With fake navigator.locks
    const lockRequest = vi.fn(async (_name: string, cb: () => Promise<unknown>) => cb());
    Object.defineProperty(navigator, "locks", {
      value: { request: lockRequest },
      configurable: true,
    });
    expect(await refreshSession()).toBe("tok_3");
    expect(lockRequest).toHaveBeenCalledWith("kestrel-session-refresh", expect.any(Function));

    // Network error throws RefreshUnavailableError and preserves existing token
    setAccessToken("keep_me");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(refreshSession()).rejects.toBeInstanceOf(RefreshUnavailableError);
    expect(getAccessToken()).toBe("keep_me");

    Object.defineProperty(navigator, "locks", { value: originalLocks, configurable: true });
  });
});
