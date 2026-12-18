import {
  asIsoTimestampString,
  asNonEmptyString,
  asNonNegativeInt,
  asNullableString,
  asRecord,
  throwContractError,
} from "@/lib/api/contract";
import type { AuditLogRead } from "@/lib/types";

export function parseAuditLogEntry(raw: unknown): AuditLogRead {
  const obj = asRecord(raw);
  const details = asRecord(obj.details);
  return {
    id: asNonNegativeInt(obj.id),
    workspace_id: asNonEmptyString(obj.workspace_id),
    actor_type: asNonEmptyString(obj.actor_type),
    actor_user_id: asNullableString(obj.actor_user_id),
    action: asNonEmptyString(obj.action),
    target_type: asNullableString(obj.target_type),
    target_id: asNullableString(obj.target_id),
    request_id: asNullableString(obj.request_id),
    details,
    created_at: asIsoTimestampString(obj.created_at),
  };
}

export function parseAuditLogList(raw: unknown): AuditLogRead[] {
  if (!Array.isArray(raw)) {
    throwContractError();
  }
  return raw.map(parseAuditLogEntry);
}
