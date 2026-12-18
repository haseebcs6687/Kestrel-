import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/errors";
import { listAuditLogs, type ListAuditLogsParams } from "@/lib/api/audit/client";

export const auditQueryKeys = {
  all: () => ["audit-logs"] as const,
  list: (params: ListAuditLogsParams = {}) => ["audit-logs", "list", params] as const,
};

function shouldRetryAuditQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.kind === "contract") return false;
    if (
      error.kind === "http" &&
      error.status !== null &&
      error.status >= 400 &&
      error.status < 500
    ) {
      return false;
    }
  }
  return failureCount < 1;
}

export function useAuditLogs(params: ListAuditLogsParams = {}, enabled = true) {
  return useQuery({
    queryKey: auditQueryKeys.list(params),
    queryFn: ({ signal }) => listAuditLogs(params, signal),
    enabled,
    staleTime: 15_000,
    retry: shouldRetryAuditQuery,
  });
}
