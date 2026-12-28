import { RefreshUnavailableError } from "@/lib/api/errors";
import { clearAccessToken, setAccessToken } from "@/lib/api/tokenStore";
import type { TokenResponse } from "@/lib/types";

export const CSRF_HEADER_NAME = "X-Kestrel-Client";
export const CSRF_HEADER_VALUE = "web";
// Long enough for a sleeping free-tier server to wake up on the first visit.
export const REFRESH_TIMEOUT_MS = 75_000;
const REFRESH_LOCK_NAME = "kestrel-session-refresh";

let inflightRefresh: Promise<string | null> | null = null;
let sessionExpiredHandler: (() => void) | null = null;

export function setSessionExpiredHandler(handler: (() => void) | null): void {
  sessionExpiredHandler = handler;
}

export function notifySessionExpired(): void {
  sessionExpiredHandler?.();
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  return typeof configured === "string" ? configured.replace(/\/+$/, "") : "";
}

async function performRefreshRequest(): Promise<string | null> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}/api/v1/auth/refresh`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
      },
      signal: controller.signal,
    });
  } catch {
    throw new RefreshUnavailableError();
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (response.status === 401 || response.status === 403) {
    clearAccessToken();
    return null;
  }

  if (response.status >= 500 || !response.ok) {
    throw new RefreshUnavailableError();
  }

  let data: Partial<TokenResponse>;
  try {
    data = (await response.json()) as Partial<TokenResponse>;
  } catch {
    throw new RefreshUnavailableError();
  }

  if (typeof data.access_token !== "string" || data.access_token.length === 0) {
    throw new RefreshUnavailableError();
  }

  setAccessToken(data.access_token);
  return data.access_token;
}

// SECURITY REQUIREMENT: Backend refresh token rotation + reuse detection (ADR-024) revokes
// the entire token family if the same cookie is presented twice. In-tab single-flight sharing
// and cross-tab Web Locks guarantee only one refresh request executes against a rotated cookie.
export async function refreshSession(): Promise<string | null> {
  if (inflightRefresh) {
    return inflightRefresh;
  }

  const runWithOptionalWebLock = async (): Promise<string | null> => {
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    if (locks && typeof locks.request === "function") {
      return locks.request(REFRESH_LOCK_NAME, () => performRefreshRequest());
    }
    return performRefreshRequest();
  };

  inflightRefresh = runWithOptionalWebLock().finally(() => {
    inflightRefresh = null;
  });

  return inflightRefresh;
}

export async function logoutRequest(): Promise<void> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);
  try {
    await fetch(`${getApiBaseUrl()}/api/v1/auth/logout`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
      },
      signal: controller.signal,
    });
  } catch {
    // Ignore transport/HTTP failures so local state always clears cleanly.
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function _resetSessionStateForTests(): void {
  inflightRefresh = null;
  sessionExpiredHandler = null;
}
