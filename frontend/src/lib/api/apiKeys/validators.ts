import {
  asIsoTimestampString,
  asNonEmptyString,
  asNullableIsoTimestampString,
  asNullableString,
  asRecord,
  throwContractError,
} from "@/lib/api/contract";
import type { ApiKeyCreatedResponse, ApiKeyRead } from "@/lib/types";

export function parseApiKeyRead(raw: unknown): ApiKeyRead {
  const obj = asRecord(raw);
  return {
    id: asNonEmptyString(obj.id),
    name: asNonEmptyString(obj.name),
    key_prefix: asNonEmptyString(obj.key_prefix),
    created_at: asIsoTimestampString(obj.created_at),
    last_used_at: asNullableIsoTimestampString(obj.last_used_at),
    revoked_at: asNullableIsoTimestampString(obj.revoked_at),
    created_by_user_id: asNullableString(obj.created_by_user_id),
  };
}

export function parseApiKeyReadList(raw: unknown): ApiKeyRead[] {
  if (!Array.isArray(raw)) {
    throwContractError();
  }
  return raw.map(parseApiKeyRead);
}

export function parseApiKeyCreatedResponse(raw: unknown): ApiKeyCreatedResponse {
  const obj = asRecord(raw);
  return {
    id: asNonEmptyString(obj.id),
    name: asNonEmptyString(obj.name),
    key_prefix: asNonEmptyString(obj.key_prefix),
    key: asNonEmptyString(obj.key),
    created_at: asIsoTimestampString(obj.created_at),
  };
}
