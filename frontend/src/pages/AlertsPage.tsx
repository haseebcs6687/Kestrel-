import { useState } from "react";
import { Bell, CheckCircle2, Play, Plus } from "lucide-react";
import { useOptionalAuth } from "@/app/auth";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { DemoWorkspaceBanner, RefreshMetaControls } from "@/components/common/AnalyticsToolbar";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { SimpleTable, type TableColumn } from "@/components/common/SimpleTable";
import { Skeleton } from "@/components/common/Skeleton";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertRuleFormDialog } from "@/features/alerts/AlertRuleFormDialog";
import { DeleteAlertRuleDialog } from "@/features/alerts/DeleteAlertRuleDialog";
import {
  AlertSeverityBadge,
  AlertStatusBadge,
  formatAlertMetricLabel,
  formatAlertValue,
  formatComparatorSymbol,
} from "@/features/alerts/SeverityBadge";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { isDemoWorkspace } from "@/lib/analytics/range";
import {
  useAcknowledgeAlert,
  useAlertRules,
  useAlertSummary,
  useAlerts,
  useCreateAlertRule,
  useDeleteAlertRule,
  useEvaluateAlertRules,
  useUpdateAlertRule,
} from "@/lib/api/alerts";
import { formatUtcDateTime } from "@/lib/format";
import type {
  AlertRead,
  AlertRuleRead,
  AlertSeverity,
  AlertStatus,
  CreateAlertRuleRequest,
  UpdateAlertRuleRequest,
} from "@/lib/types";

type ActiveTab = "alerts" | "rules";
type StatusFilter = "all" | AlertStatus;
type SeverityFilter = "all" | AlertSeverity;

export function AlertsPage() {
  useDocumentTitle("Alerts · Kestrel");
  const auth = useOptionalAuth();
  const isAdmin = auth?.user?.role === "admin";
  const showDemoBanner = isDemoWorkspace(auth?.workspace?.slug);

  const [activeTab, setActiveTab] = useState<ActiveTab>("alerts");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");

  const alertsQuery = useAlerts(
    {
      status: statusFilter === "all" ? null : statusFilter,
      severity: severityFilter === "all" ? null : severityFilter,
    },
    true,
  );
  const rulesQuery = useAlertRules(true);
  const summaryQuery = useAlertSummary(true);

  const createMutation = useCreateAlertRule();
  const updateMutation = useUpdateAlertRule();
  const deleteMutation = useDeleteAlertRule();
  const ackMutation = useAcknowledgeAlert();
  const evaluateMutation = useEvaluateAlertRules();

  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<AlertRuleRead | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AlertRuleRead | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [togglingRuleId, setTogglingRuleId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState<string | null>(null);

  function openCreateDialog() {
    setActionError(null);
    setEditTarget(null);
    setFormOpen(true);
  }

  function openEditDialog(rule: AlertRuleRead) {
    setActionError(null);
    setEditTarget(rule);
    setFormOpen(true);
  }

  async function handleCreateRule(payload: CreateAlertRuleRequest) {
    await createMutation.mutateAsync(payload);
    setFormOpen(false);
    setLiveMessage("Alert rule created.");
  }

  async function handleUpdateRule(ruleId: string, payload: UpdateAlertRuleRequest) {
    await updateMutation.mutateAsync({ ruleId, payload });
    setFormOpen(false);
    setEditTarget(null);
    setLiveMessage("Alert rule updated.");
  }

  async function handleToggleRule(rule: AlertRuleRead) {
    setActionError(null);
    setTogglingRuleId(rule.id);
    try {
      await updateMutation.mutateAsync({
        ruleId: rule.id,
        payload: { is_enabled: !rule.is_enabled },
      });
      setLiveMessage(rule.is_enabled ? "Alert rule disabled." : "Alert rule enabled.");
    } catch (err) {
      setActionError(getSafeDashboardErrorMessage(err));
    } finally {
      setTogglingRuleId(null);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      setLiveMessage("Alert rule deleted.");
    } catch (err) {
      setDeleteError(getSafeDashboardErrorMessage(err));
    }
  }

  async function handleAcknowledge(alertItem: AlertRead) {
    setActionError(null);
    setAcknowledgingId(alertItem.id);
    try {
      await ackMutation.mutateAsync(alertItem.id);
      setLiveMessage(`Acknowledged "${alertItem.rule_name}".`);
    } catch (err) {
      setActionError(getSafeDashboardErrorMessage(err));
    } finally {
      setAcknowledgingId(null);
    }
  }

  async function handleEvaluateNow() {
    setActionError(null);
    try {
      const result = await evaluateMutation.mutateAsync();
      setLiveMessage(
        `Evaluated ${result.evaluated_rules} rules (${result.fired} fired, ${result.resolved} resolved).`,
      );
    } catch (err) {
      setActionError(getSafeDashboardErrorMessage(err));
    }
  }

  const alertColumns: TableColumn<AlertRead>[] = [
    {
      key: "severity",
      header: "Severity",
      cell: (row) => <AlertSeverityBadge severity={row.severity} />,
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => (
        <div className="flex flex-col gap-1">
          <AlertStatusBadge status={row.status} />
          {row.acknowledged_at && (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <CheckCircle2 className="size-3" aria-hidden="true" />
              Acknowledged
            </span>
          )}
        </div>
      ),
    },
    {
      key: "summary",
      header: "Alert",
      cell: (row) => (
        <div className="space-y-0.5">
          <p className="font-medium text-foreground">{row.rule_name}</p>
          <p className="text-xs text-muted-foreground">{row.summary}</p>
        </div>
      ),
    },
    {
      key: "values",
      header: "Observed / Threshold",
      align: "right",
      cell: (row) => (
        <div className="text-right tabular-nums">
          <p className="font-medium text-foreground" title={row.observed_value ?? undefined}>
            {formatAlertValue(row.metric, row.observed_value)}
          </p>
          <p className="text-xs text-muted-foreground" title={row.threshold}>
            {formatComparatorSymbol(row.comparator)} {formatAlertValue(row.metric, row.threshold)}
          </p>
        </div>
      ),
    },
    {
      key: "timestamps",
      header: "Timeline (UTC)",
      cell: (row) => (
        <div className="space-y-0.5 text-xs text-muted-foreground">
          <p>Fired: {formatUtcDateTime(row.fired_at)}</p>
          {row.resolved_at && <p>Resolved: {formatUtcDateTime(row.resolved_at)}</p>}
        </div>
      ),
    },
    ...(isAdmin
      ? [
          {
            key: "actions",
            header: "Actions",
            align: "right" as const,
            cell: (row: AlertRead) =>
              row.acknowledged_at ? (
                <span className="text-xs text-muted-foreground">
                  {formatUtcDateTime(row.acknowledged_at)}
                </span>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={acknowledgingId === row.id}
                  onClick={() => void handleAcknowledge(row)}
                >
                  {acknowledgingId === row.id ? "Acknowledging..." : "Acknowledge"}
                </Button>
              ),
          },
        ]
      : []),
  ];

  const ruleColumns: TableColumn<AlertRuleRead>[] = [
    {
      key: "name",
      header: "Rule",
      cell: (row) => (
        <div className="space-y-0.5">
          <p className="font-medium text-foreground">{row.name}</p>
          <p className="text-xs text-muted-foreground">
            {row.scope_provider || row.scope_model
              ? `${row.scope_provider ?? "*"} / ${row.scope_model ?? "*"}`
              : "All workspace traffic"}
          </p>
        </div>
      ),
    },
    {
      key: "condition",
      header: "Condition",
      cell: (row) => (
        <div className="space-y-0.5 text-xs">
          <p className="font-medium text-foreground">
            {formatAlertMetricLabel(row.metric)} {formatComparatorSymbol(row.comparator)}{" "}
            <span className="tabular-nums" title={row.threshold}>
              {formatAlertValue(row.metric, row.threshold)}
            </span>
          </p>
          <p className="text-muted-foreground">Window: {row.window_minutes}m</p>
        </div>
      ),
    },
    {
      key: "severity",
      header: "Severity",
      cell: (row) => <AlertSeverityBadge severity={row.severity} />,
    },
    {
      key: "state",
      header: "State",
      cell: (row) => (
        <Badge variant={row.is_enabled ? "success" : "neutral"}>
          {row.is_enabled ? "Enabled" : "Disabled"}
        </Badge>
      ),
    },
    ...(isAdmin
      ? [
          {
            key: "actions",
            header: "Actions",
            align: "right" as const,
            cell: (row: AlertRuleRead) => (
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={togglingRuleId === row.id}
                  onClick={() => void handleToggleRule(row)}
                >
                  {row.is_enabled ? "Disable" : "Enable"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openEditDialog(row)}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteTarget(row);
                  }}
                >
                  Delete
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const isRefreshing = alertsQuery.isFetching || rulesQuery.isFetching || summaryQuery.isFetching;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alerts"
        description="Monitor deduplicated threshold alerts and manage evaluation rules across your workspace."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, { label: "Alerts" }]}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <DemoWorkspaceBanner visible={showDemoBanner} />
            <RefreshMetaControls
              latestUpdatedAt={Math.max(alertsQuery.dataUpdatedAt, rulesQuery.dataUpdatedAt)}
              isFetching={isRefreshing}
              liveAnnouncement=""
              onRefresh={() => {
                void alertsQuery.refetch();
                void rulesQuery.refetch();
                void summaryQuery.refetch();
              }}
            />
            {isAdmin && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={evaluateMutation.isPending}
                  onClick={() => void handleEvaluateNow()}
                >
                  <Play className="size-4" aria-hidden="true" />
                  {evaluateMutation.isPending ? "Evaluating..." : "Evaluate now"}
                </Button>
                <Button type="button" size="sm" onClick={openCreateDialog}>
                  <Plus className="size-4" aria-hidden="true" />
                  New rule
                </Button>
              </>
            )}
          </div>
        }
      />

      {liveMessage && (
        <p
          role="status"
          aria-live="polite"
          className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground"
        >
          {liveMessage}
        </p>
      )}

      {actionError && (
        <p className="text-sm text-danger-fg" role="alert">
          {actionError}
        </p>
      )}

      <section aria-label="Alert summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Firing alerts</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {summaryQuery.data ? summaryQuery.data.firing_count : "—"}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Unacknowledged firing</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {summaryQuery.data ? summaryQuery.data.unacknowledged_firing_count : "—"}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Critical firing</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {summaryQuery.data ? summaryQuery.data.critical_firing_count : "—"}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Configured rules</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {rulesQuery.data ? rulesQuery.data.length : "—"}
            </CardTitle>
          </CardHeader>
        </Card>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div role="tablist" aria-label="Alerts sections" className="flex items-center gap-2">
          <Button
            type="button"
            role="tab"
            aria-selected={activeTab === "alerts"}
            variant={activeTab === "alerts" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveTab("alerts")}
          >
            Alerts
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={activeTab === "rules"}
            variant={activeTab === "rules" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveTab("rules")}
          >
            Rules
          </Button>
        </div>

        {activeTab === "alerts" && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1" aria-label="Filter alerts by status">
              {(["all", "firing", "resolved"] as const).map((statusOption) => (
                <Button
                  key={statusOption}
                  type="button"
                  size="sm"
                  variant={statusFilter === statusOption ? "secondary" : "ghost"}
                  onClick={() => setStatusFilter(statusOption)}
                >
                  {statusOption === "all"
                    ? "All"
                    : statusOption === "firing"
                      ? "Firing"
                      : "Resolved"}
                </Button>
              ))}
            </div>

            <select
              aria-label="Filter alerts by severity"
              value={severityFilter}
              onChange={(event) => setSeverityFilter(event.target.value as SeverityFilter)}
              className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground"
            >
              <option value="all">All severities</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="info">Info</option>
            </select>
          </div>
        )}
      </div>

      {activeTab === "alerts" ? (
        <Card>
          <CardHeader>
            <CardTitle>Alert incidents</CardTitle>
            <CardDescription>
              Deduplicated threshold breaches and resolved historical incidents.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {alertsQuery.isLoading ? (
              <div className="space-y-3" aria-label="Loading alerts">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : alertsQuery.isError ? (
              <ErrorState
                message={getSafeDashboardErrorMessage(alertsQuery.error)}
                onRetry={() => void alertsQuery.refetch()}
              />
            ) : (alertsQuery.data ?? []).length === 0 ? (
              <EmptyState
                icon={Bell}
                title="No alerts recorded"
                description="Create an alert rule or adjust status and severity filters to inspect incidents."
              />
            ) : (
              <SimpleTable
                rows={alertsQuery.data ?? []}
                columns={alertColumns}
                rowKey={(row) => row.id}
                caption="Workspace alert incidents ordered with active firing alerts first"
              />
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Alert rules</CardTitle>
            <CardDescription>
              Workspace-scoped threshold rules evaluated continuously by the background worker.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {rulesQuery.isLoading ? (
              <div className="space-y-3" aria-label="Loading alert rules">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : rulesQuery.isError ? (
              <ErrorState
                message={getSafeDashboardErrorMessage(rulesQuery.error)}
                onRetry={() => void rulesQuery.refetch()}
              />
            ) : (rulesQuery.data ?? []).length === 0 ? (
              <EmptyState
                icon={Bell}
                title="No alert rules configured"
                description={
                  isAdmin
                    ? "Create your first rule to monitor error rates, P95 latency, daily spend, or provider health."
                    : "Ask a workspace administrator to create alert rules."
                }
                action={
                  isAdmin ? (
                    <Button type="button" size="sm" onClick={openCreateDialog}>
                      <Plus className="size-4" aria-hidden="true" />
                      New rule
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <SimpleTable
                rows={rulesQuery.data ?? []}
                columns={ruleColumns}
                rowKey={(row) => row.id}
                caption="Configured workspace alert rules"
              />
            )}
          </CardContent>
        </Card>
      )}

      <AlertRuleFormDialog
        open={formOpen}
        target={editTarget}
        submitting={createMutation.isPending || updateMutation.isPending}
        onOpenChange={(next) => {
          setFormOpen(next);
          if (!next) setEditTarget(null);
        }}
        onCreate={handleCreateRule}
        onUpdate={handleUpdateRule}
      />

      <DeleteAlertRuleDialog
        target={deleteTarget}
        deleting={deleteMutation.isPending}
        errorMessage={deleteError}
        onCancel={() => {
          setDeleteError(null);
          setDeleteTarget(null);
        }}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  );
}
