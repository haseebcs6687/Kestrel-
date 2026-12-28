import {
  ApiError,
  RefreshUnavailableError,
  SAFE_NETWORK_ERROR_MESSAGE,
  SAFE_SERVER_ERROR_MESSAGE,
} from "@/lib/api/errors";
import {
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  getApiBaseUrl,
  notifySessionExpired,
  refreshSession,
} from "@/lib/api/session";
import { getAccessToken } from "@/lib/api/tokenStore";
import type {
  ApiErrorBody,
  ChangePasswordRequest,
  LoginRequest,
  MeResponse,
  RegisterRequest,
  TokenResponse,
  UserRead,
} from "@/lib/types";

export const REQUEST_TIMEOUT_MS = 15_000;

const NO_RETRY_AUTH_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/demo-login",
  "/api/v1/auth/register",
  "/api/v1/auth/refresh",
  "/api/v1/auth/logout",
]);

export interface ApiFetchOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  auth?: boolean;
  cache?: RequestCache;
  signal?: AbortSignal;
}

function normalizePath(path: string): string {
  return path.startsWith("/") ? path : `/${path}`;
}

function parseFieldErrors(body: ApiErrorBody | null): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  if (!body || !Array.isArray(body.detail)) {
    return fieldErrors;
  }
  for (const item of body.detail) {
    if (!item || !Array.isArray(item.loc) || item.loc.length === 0) continue;
    const rawKey = item.loc[item.loc.length - 1];
    if (rawKey === undefined || rawKey === null) continue;
    const key = String(rawKey);
    if (typeof item.msg === "string" && item.msg.length > 0 && !fieldErrors[key]) {
      fieldErrors[key] = item.msg;
    }
  }
  return fieldErrors;
}

function selectSafeHttpErrorMessage(path: string, status: number): string {
  if (path === "/api/v1/auth/login" && status === 401) {
    return "Invalid email or password.";
  }
  if (path === "/api/v1/auth/demo-login" && status === 404) {
    return "The demo is not available right now.";
  }
  if (path === "/api/v1/auth/change-password" && status === 403) {
    return "Password changes are disabled for the demo account.";
  }
  if (path === "/api/v1/auth/register" && status === 403) {
    return "Registration is currently disabled.";
  }
  if (path === "/api/v1/auth/register" && status === 409) {
    return "That email is already registered.";
  }
  if (path === "/api/v1/api-keys" && status === 409) {
    return "Active API key limit reached (20). Revoke an existing key before creating another.";
  }
  if (path === "/api/v1/pricing/models" && status === 409) {
    return "A price for this model and effective date already exists.";
  }
  if (path.startsWith("/api/v1/providers") && status === 409) {
    return "A provider connection with this name already exists.";
  }
  if (path.startsWith("/api/v1/providers") && status === 503) {
    return "Provider credentials encryption is not configured on the server.";
  }
  if (path === "/api/v1/users" && status === 409) {
    return "That email is already registered.";
  }
  if (path.startsWith("/api/v1/users/") && (status === 409 || status === 400)) {
    return "Cannot deactivate or demote the last active administrator.";
  }
  if (path === "/api/v1/auth/change-password" && status === 400) {
    return "Current password is incorrect or matches the new password.";
  }
  if (status === 401) {
    return "Your session has expired. Please sign in again.";
  }
  if (status === 403) {
    return "You do not have permission to perform this action.";
  }
  if (status === 404) {
    return "The requested resource could not be found.";
  }
  if (status === 422) {
    return "Please check the highlighted fields and try again.";
  }
  if (status === 429) {
    return "Too many requests. Please wait a moment and try again.";
  }
  if (status >= 500) {
    return SAFE_SERVER_ERROR_MESSAGE;
  }
  return "Unable to complete the request. Please try again.";
}

async function readJsonSafely(response: Response): Promise<ApiErrorBody | null> {
  try {
    return (await response.json()) as ApiErrorBody;
  } catch {
    return null;
  }
}

async function executeFetch<T>(
  normalizedPath: string,
  options: ApiFetchOptions,
  hasRetried: boolean,
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options.headers ?? {}),
  };

  let encodedBody: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    encodedBody = JSON.stringify(options.body);
  }

  const token = options.auth !== false ? getAccessToken() : null;
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const isSensitiveNoStoreEndpoint =
    normalizedPath.startsWith("/api/v1/auth") || normalizedPath.startsWith("/api/v1/api-keys");

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${normalizedPath}`, {
      method: options.method ?? (encodedBody !== undefined ? "POST" : "GET"),
      headers,
      body: encodedBody,
      credentials: "same-origin",
      cache: options.cache ?? (isSensitiveNoStoreEndpoint ? "no-store" : "default"),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError({
      status: null,
      kind: "network",
      message: SAFE_NETWORK_ERROR_MESSAGE,
    });
  } finally {
    window.clearTimeout(timeoutId);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }

  const canRefreshOn401 =
    response.status === 401 &&
    !hasRetried &&
    options.auth !== false &&
    !NO_RETRY_AUTH_PATHS.has(normalizedPath);

  if (canRefreshOn401) {
    let refreshedToken: string | null;
    try {
      refreshedToken = await refreshSession();
    } catch (err) {
      if (err instanceof RefreshUnavailableError) {
        throw new ApiError({
          status: null,
          kind: "network",
          message: SAFE_NETWORK_ERROR_MESSAGE,
        });
      }
      throw err;
    }

    if (refreshedToken) {
      return executeFetch<T>(normalizedPath, options, true);
    }

    notifySessionExpired();
    throw new ApiError({
      status: 401,
      kind: "http",
      message: selectSafeHttpErrorMessage(normalizedPath, 401),
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  if (!response.ok) {
    const parsedBody = await readJsonSafely(response);
    const fieldErrors = response.status === 422 ? parseFieldErrors(parsedBody) : {};
    throw new ApiError({
      status: response.status,
      kind: "http",
      message: selectSafeHttpErrorMessage(normalizedPath, response.status),
      fieldErrors,
    });
  }

  const data = await readJsonSafely(response);
  if (data === null) {
    throw new ApiError({
      status: response.status,
      kind: "http",
      message: SAFE_SERVER_ERROR_MESSAGE,
    });
  }

  return data as T;
}

export function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  return executeFetch<T>(normalizePath(path), options, false);
}

export function loginRequest(payload: LoginRequest): Promise<TokenResponse> {
  return apiFetch<TokenResponse>("/api/v1/auth/login", {
    method: "POST",
    body: payload,
    auth: false,
  });
}

export function demoLoginRequest(): Promise<TokenResponse> {
  return apiFetch<TokenResponse>("/api/v1/auth/demo-login", {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE },
    auth: false,
  });
}

export function registerRequest(payload: RegisterRequest): Promise<UserRead> {
  return apiFetch<UserRead>("/api/v1/auth/register", {
    method: "POST",
    body: payload,
    auth: false,
  });
}

export function fetchMeRequest(): Promise<MeResponse> {
  return apiFetch<MeResponse>("/api/v1/auth/me", {
    method: "GET",
  });
}

export function changePasswordRequest(payload: ChangePasswordRequest): Promise<void> {
  return apiFetch<void>("/api/v1/auth/change-password", {
    method: "POST",
    body: payload,
    cache: "no-store",
  });
}
