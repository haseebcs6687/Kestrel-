import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import {
  parseProviderConnection,
  parseProviderConnectionList,
  parseProviderHealthCheck,
  parseProviderHealthCheckList,
} from "@/lib/api/providers/validators";
import type {
  CreateProviderRequest,
  ProviderConnectionRead,
  ProviderHealthCheckRead,
  UpdateProviderRequest,
} from "@/lib/types";

function requireProviderId(rawId: string): string {
  const trimmed = rawId.trim();
  if (trimmed.length === 0) {
    throw new ApiError({
      status: null,
      kind: "http",
      message: "Invalid provider connection identifier.",
    });
  }
  return encodeURIComponent(trimmed);
}

export async function listProviders(signal?: AbortSignal): Promise<ProviderConnectionRead[]> {
  const raw = await apiFetch<unknown>("/api/v1/providers", {
    cache: "no-store",
    signal,
  });
  return parseProviderConnectionList(raw);
}

export async function createProvider(
  payload: CreateProviderRequest,
): Promise<ProviderConnectionRead> {
  const raw = await apiFetch<unknown>("/api/v1/providers", {
    method: "POST",
    body: payload,
    cache: "no-store",
  });
  return parseProviderConnection(raw);
}

export async function updateProvider(
  providerId: string,
  payload: UpdateProviderRequest,
): Promise<ProviderConnectionRead> {
  const idPart = requireProviderId(providerId);
  const raw = await apiFetch<unknown>(`/api/v1/providers/${idPart}`, {
    method: "PATCH",
    body: payload,
    cache: "no-store",
  });
  return parseProviderConnection(raw);
}

export async function deleteProvider(providerId: string): Promise<void> {
  const idPart = requireProviderId(providerId);
  await apiFetch<void>(`/api/v1/providers/${idPart}`, {
    method: "DELETE",
    cache: "no-store",
  });
}

export async function runProviderCheck(providerId: string): Promise<ProviderHealthCheckRead> {
  const idPart = requireProviderId(providerId);
  const raw = await apiFetch<unknown>(`/api/v1/providers/${idPart}/check`, {
    method: "POST",
    cache: "no-store",
  });
  return parseProviderHealthCheck(raw);
}

export async function listProviderHealth(
  providerId: string,
  limit = 20,
  signal?: AbortSignal,
): Promise<ProviderHealthCheckRead[]> {
  const idPart = requireProviderId(providerId);
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
  const params = new URLSearchParams({ limit: String(safeLimit) });
  const raw = await apiFetch<unknown>(`/api/v1/providers/${idPart}/health?${params.toString()}`, {
    cache: "no-store",
    signal,
  });
  return parseProviderHealthCheckList(raw);
}
