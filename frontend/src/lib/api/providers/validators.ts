import {
  asBoolean,
  asIsoTimestampString,
  asNonEmptyString,
  asNonNegativeInt,
  asNullableIsoTimestampString,
  asNullableString,
  asRecord,
  asString,
  throwContractError,
} from "@/lib/api/contract";
import type {
  ProviderCheckStatus,
  ProviderConnectionRead,
  ProviderHealthCheckRead,
  ProviderHealthStatus,
  ProviderType,
} from "@/lib/types";

const VALID_PROVIDER_TYPES: ReadonlySet<string> = new Set<ProviderType>([
  "openai_compatible",
  "gemini",
  "ollama",
]);

const VALID_CHECK_STATUSES: ReadonlySet<string> = new Set<ProviderCheckStatus>([
  "healthy",
  "degraded",
  "unhealthy",
]);

const VALID_LATEST_STATUSES: ReadonlySet<string> = new Set<ProviderHealthStatus>([
  "healthy",
  "degraded",
  "unhealthy",
  "unchecked",
]);

function asNullableNonNegativeInt(value: unknown): number | null {
  if (value === null) return null;
  return asNonNegativeInt(value);
}

export function parseProviderConnection(raw: unknown): ProviderConnectionRead {
  const obj = asRecord(raw);
  // Defense in depth: backend must never serialize plaintext or ciphertext credentials.
  if ("api_key" in obj || "encrypted_api_key" in obj) {
    throwContractError();
  }

  const providerType = asString(obj.provider_type);
  const latestStatus = asString(obj.latest_status);
  if (!VALID_PROVIDER_TYPES.has(providerType) || !VALID_LATEST_STATUSES.has(latestStatus)) {
    throwContractError();
  }

  return {
    id: asNonEmptyString(obj.id),
    name: asNonEmptyString(obj.name),
    provider_type: providerType as ProviderType,
    base_url: asNullableString(obj.base_url),
    default_model: asNullableString(obj.default_model),
    has_api_key: asBoolean(obj.has_api_key),
    is_enabled: asBoolean(obj.is_enabled),
    created_by_user_id: asNullableString(obj.created_by_user_id),
    created_at: asIsoTimestampString(obj.created_at),
    updated_at: asIsoTimestampString(obj.updated_at),
    latest_status: latestStatus as ProviderHealthStatus,
    last_checked_at: asNullableIsoTimestampString(obj.last_checked_at),
    latest_latency_ms: asNullableNonNegativeInt(obj.latest_latency_ms),
    latest_error_type: asNullableString(obj.latest_error_type),
  };
}

export function parseProviderConnectionList(raw: unknown): ProviderConnectionRead[] {
  if (!Array.isArray(raw)) {
    throwContractError();
  }
  return raw.map(parseProviderConnection);
}

export function parseProviderHealthCheck(raw: unknown): ProviderHealthCheckRead {
  const obj = asRecord(raw);
  const status = asString(obj.status);
  if (!VALID_CHECK_STATUSES.has(status)) {
    throwContractError();
  }

  return {
    id: asNonEmptyString(obj.id),
    provider_connection_id: asNonEmptyString(obj.provider_connection_id),
    status: status as ProviderCheckStatus,
    latency_ms: asNullableNonNegativeInt(obj.latency_ms),
    error_type: asNullableString(obj.error_type),
    checked_at: asIsoTimestampString(obj.checked_at),
  };
}

export function parseProviderHealthCheckList(raw: unknown): ProviderHealthCheckRead[] {
  if (!Array.isArray(raw)) {
    throwContractError();
  }
  return raw.map(parseProviderHealthCheck);
}
