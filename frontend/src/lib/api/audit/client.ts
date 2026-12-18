import { apiFetch } from "@/lib/api/client";
import { parseAuditLogList } from "@/lib/api/audit/validators";
import type { AuditLogRead } from "@/lib/types";

export interface ListAuditLogsParams {
  limit?: number;
  offset?: number;
  action?: string | null;
}

export async function listAuditLogs(
  params: ListAuditLogsParams = {},
  signal?: AbortSignal,
): Promise<AuditLogRead[]> {
  const search = new URLSearchParams();
  if (typeof params.limit === "number") {
    search.set("limit", String(params.limit));
  }
  if (typeof params.offset === "number") {
    search.set("offset", String(params.offset));
  }
  if (params.action && params.action.trim().length > 0) {
    search.set("action", params.action.trim());
  }
  const qs = search.toString();
  const path = qs ? `/api/v1/audit-logs?${qs}` : "/api/v1/audit-logs";
  const raw = await apiFetch<unknown>(path, {
    cache: "no-store",
    signal,
  });
  return parseAuditLogList(raw);
}
