import { useState, type FormEvent } from "react";
import { FileText, ShieldAlert } from "lucide-react";
import { useOptionalAuth } from "@/app/auth";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { RefreshMetaControls } from "@/components/common/AnalyticsToolbar";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { SimpleTable, type TableColumn } from "@/components/common/SimpleTable";
import { Skeleton } from "@/components/common/Skeleton";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { useAuditLogs } from "@/lib/api/audit";
import { formatUtcDateTime } from "@/lib/format";
import type { AuditLogRead } from "@/lib/types";
import { validateOptionalAuditAction } from "@/lib/validation/setupForms";

const PAGE_SIZE = 25;

export function AuditLogsPage() {
  useDocumentTitle("Audit Log · Kestrel");
  const auth = useOptionalAuth();
  const isAdmin = auth?.user?.role === "admin";

  const [page, setPage] = useState(0);
  const [actionInput, setActionInput] = useState("");
  const [appliedAction, setAppliedAction] = useState<string | null>(null);
  const [actionFilterError, setActionFilterError] = useState<string | null>(null);
  const [actorTypeFilter, setActorTypeFilter] = useState<string>("all");
  const [targetTypeFilter, setTargetTypeFilter] = useState<string>("all");

  const auditQuery = useAuditLogs(
    {
      limit: PAGE_SIZE + 1,
      offset: page * PAGE_SIZE,
      action: appliedAction,
    },
    isAdmin,
  );

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Audit Log" }]}
          title="Audit Log"
          description="Immutable workspace security and administrative activity trail"
        />
        <Card>
          <CardContent className="pt-5">
            <EmptyState
              icon={ShieldAlert}
              headingAs="h2"
              title="Admin access required"
              description="Only workspace administrators can inspect audit logs."
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const rawRows = auditQuery.data ?? [];
  const hasNextPage = rawRows.length > PAGE_SIZE;
  const pageRows = rawRows.slice(0, PAGE_SIZE);

  const distinctTargetTypes = Array.from(
    new Set(
      pageRows
        .map((row) => row.target_type)
        .filter((val): val is string => Boolean(val && val.length > 0)),
    ),
  ).sort();

  const filteredRows = pageRows.filter((row) => {
    if (actorTypeFilter !== "all" && row.actor_type !== actorTypeFilter) {
      return false;
    }
    if (targetTypeFilter !== "all" && row.target_type !== targetTypeFilter) {
      return false;
    }
    return true;
  });

  function handleActionFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionFilterError(null);
    const result = validateOptionalAuditAction(actionInput);
    if (!result.ok) {
      setActionFilterError(result.error);
      return;
    }
    setPage(0);
    setAppliedAction(result.value);
  }

  function handleClearFilters() {
    setActionInput("");
    setAppliedAction(null);
    setActionFilterError(null);
    setActorTypeFilter("all");
    setTargetTypeFilter("all");
    setPage(0);
  }

  const columns: Array<TableColumn<AuditLogRead>> = [
    {
      key: "created_at",
      header: "Time (UTC)",
      cell: (row) => (
        <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
          {formatUtcDateTime(row.created_at)}
        </span>
      ),
    },
    {
      key: "actor",
      header: "Actor",
      cell: (row) => (
        <div className="space-y-0.5">
          <Badge variant="neutral">{row.actor_type}</Badge>
          {row.actor_user_id && (
            <p className="font-mono text-xs text-muted-foreground" title={row.actor_user_id}>
              {row.actor_user_id.slice(0, 8)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "action",
      header: "Action",
      cell: (row) => <code className="font-mono text-xs text-heading">{row.action}</code>,
    },
    {
      key: "target",
      header: "Target",
      cell: (row) => (
        <div className="text-xs">
          <p className="font-medium text-foreground">{row.target_type ?? "—"}</p>
          {row.target_id && (
            <p className="font-mono text-muted-foreground" title={row.target_id}>
              {row.target_id.slice(0, 16)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "request_id",
      header: "Request ID",
      cell: (row) => (
        <span
          className="font-mono text-xs text-muted-foreground"
          title={row.request_id ?? undefined}
        >
          {row.request_id ? row.request_id.slice(0, 12) : "—"}
        </span>
      ),
    },
    {
      key: "details",
      header: "Details",
      cell: (row) => (
        <pre className="max-w-xs overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground">
          {JSON.stringify(row.details, null, 2)}
        </pre>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Audit Log" }]}
        title="Audit Log"
        description="Inspect immutable administrative, authentication, and governance events for this workspace."
        actions={
          <RefreshMetaControls
            latestUpdatedAt={auditQuery.dataUpdatedAt}
            isFetching={auditQuery.isFetching}
            liveAnnouncement=""
            onRefresh={() => void auditQuery.refetch()}
          />
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
          <CardDescription>
            Action filters on the server; Actor type and Target type filter the currently loaded
            page client-side.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleActionFilterSubmit} className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1 space-y-1">
              <label htmlFor="audit-action-filter" className="text-xs font-medium text-foreground">
                Action (server-side exact match)
              </label>
              <input
                id="audit-action-filter"
                type="text"
                value={actionInput}
                onChange={(event) => setActionInput(event.target.value)}
                placeholder="e.g. auth.login or api_key.create"
                className="w-full rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="audit-actor-type-filter"
                className="text-xs font-medium text-foreground"
              >
                Actor type (client-side)
              </label>
              <select
                id="audit-actor-type-filter"
                value={actorTypeFilter}
                onChange={(event) => setActorTypeFilter(event.target.value)}
                className="rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground"
              >
                <option value="all">All actors</option>
                <option value="user">user</option>
                <option value="api_key">api_key</option>
                <option value="system">system</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="audit-target-type-filter"
                className="text-xs font-medium text-foreground"
              >
                Target type (client-side)
              </label>
              <select
                id="audit-target-type-filter"
                value={targetTypeFilter}
                onChange={(event) => setTargetTypeFilter(event.target.value)}
                className="rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground"
              >
                <option value="all">All targets</option>
                {distinctTargetTypes.map((targetType) => (
                  <option key={targetType} value={targetType}>
                    {targetType}
                  </option>
                ))}
              </select>
            </div>

            <Button type="submit" size="sm">
              Apply
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={handleClearFilters}>
              Reset
            </Button>
          </form>
          {actionFilterError && (
            <p className="mt-2 text-xs text-danger-fg" role="alert">
              {actionFilterError}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>Audit entries</CardTitle>
            <CardDescription>
              Page {page + 1} (showing up to {PAGE_SIZE} entries per page).
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page === 0 || auditQuery.isFetching}
              onClick={() => setPage((prev) => Math.max(0, prev - 1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!hasNextPage || auditQuery.isFetching}
              onClick={() => setPage((prev) => prev + 1)}
            >
              Next
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {auditQuery.isPending ? (
            <div className="space-y-3" aria-label="Loading audit logs">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : auditQuery.isError ? (
            <ErrorState
              message={getSafeDashboardErrorMessage(auditQuery.error)}
              onRetry={() => void auditQuery.refetch()}
            />
          ) : filteredRows.length === 0 ? (
            <EmptyState
              icon={FileText}
              headingAs="h2"
              title="No audit entries found"
              description="Try clearing filters or triggering an administrative action."
            />
          ) : (
            <SimpleTable
              caption="Workspace audit logs ordered newest first"
              columns={columns}
              rows={filteredRows}
              rowKey={(row) => String(row.id)}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
