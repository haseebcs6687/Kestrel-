import {
  asBoolean,
  asIsoTimestampString,
  asNonEmptyString,
  asNullableIsoTimestampString,
  asRecord,
  asString,
  throwContractError,
} from "@/lib/api/contract";
import type { UserRead, UserRole } from "@/lib/types";

const VALID_ROLES: ReadonlySet<string> = new Set(["admin", "viewer"]);

export function parseUserRead(raw: unknown): UserRead {
  const obj = asRecord(raw);
  if ("password" in obj || "password_hash" in obj) {
    throwContractError();
  }
  const role = asString(obj.role);
  if (!VALID_ROLES.has(role)) {
    throwContractError();
  }
  return {
    id: asNonEmptyString(obj.id),
    email: asNonEmptyString(obj.email),
    role: role as UserRole,
    is_active: asBoolean(obj.is_active),
    workspace_id: asNonEmptyString(obj.workspace_id),
    created_at: asIsoTimestampString(obj.created_at),
    last_login_at: asNullableIsoTimestampString(obj.last_login_at),
  };
}

export function parseUserList(raw: unknown): UserRead[] {
  if (!Array.isArray(raw)) {
    throwContractError();
  }
  return raw.map(parseUserRead);
}
