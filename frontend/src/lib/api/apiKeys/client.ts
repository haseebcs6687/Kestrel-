import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { parseApiKeyCreatedResponse, parseApiKeyReadList } from "@/lib/api/apiKeys/validators";
import type { ApiKeyCreatedResponse, ApiKeyRead, CreateApiKeyRequest } from "@/lib/types";

export async function listApiKeys(signal?: AbortSignal): Promise<ApiKeyRead[]> {
  const raw = await apiFetch<unknown>("/api/v1/api-keys", {
    cache: "no-store",
    signal,
  });
  return parseApiKeyReadList(raw);
}

export async function createApiKey(payload: CreateApiKeyRequest): Promise<ApiKeyCreatedResponse> {
  const raw = await apiFetch<unknown>("/api/v1/api-keys", {
    method: "POST",
    body: payload,
    cache: "no-store",
  });
  return parseApiKeyCreatedResponse(raw);
}

export async function revokeApiKey(keyId: string): Promise<void> {
  const trimmed = keyId.trim();
  if (trimmed.length === 0) {
    throw new ApiError({
      status: null,
      kind: "http",
      message: "Invalid API key identifier.",
    });
  }
  await apiFetch<void>(`/api/v1/api-keys/${encodeURIComponent(trimmed)}/revoke`, {
    method: "POST",
    cache: "no-store",
  });
}
