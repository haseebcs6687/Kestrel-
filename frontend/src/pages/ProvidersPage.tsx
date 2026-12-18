import { useState } from "react";
import { Plus, Server } from "lucide-react";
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
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { DeleteProviderDialog } from "@/features/providers/DeleteProviderDialog";
import { ProviderFormDialog } from "@/features/providers/ProviderFormDialog";
import { ProviderHealthHistoryDialog } from "@/features/providers/ProviderHealthHistoryDialog";
import {
  ProviderStatusBadge,
  formatProviderTypeLabel,
} from "@/features/providers/ProviderStatusBadge";
import { isDemoWorkspace } from "@/lib/analytics/range";
import {
  useCreateProvider,
  useDeleteProvider,
  useProviders,
  useRunProviderCheck,
  useUpdateProvider,
} from "@/lib/api/providers";
import { formatMs, formatUtcDateTime, formatUtcShortTime } from "@/lib/format";
import type {
  CreateProviderRequest,
  ProviderConnectionRead,
  UpdateProviderRequest,
} from "@/lib/types";

export function ProvidersPage() {
  useDocumentTitle("Providers · Kestrel");
  const auth = useOptionalAuth();
  const isAdmin = auth?.user?.role === "admin";
  const showDemoBanner = isDemoWorkspace(auth?.workspace?.slug);

  const providersQuery = useProviders(true);
  const createMutation = useCreateProvider();
  const updateMutation = useUpdateProvider();
  const deleteMutation = useDeleteProvider();
  const checkMutation = useRunProviderCheck();

  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<ProviderConnectionRead | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProviderConnectionRead | null>(null);
  const [historyTarget, setHistoryTarget] = useState<ProviderConnectionRead | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  function openCreateDialog() {
    setActionError(null);
    setEditTarget(null);
    setFormOpen(true);
  }

  function openEditDialog(target: ProviderConnectionRead) {
    setActionError(null);
    setEditTarget(target);
    setFormOpen(true);
  }

  async function handleCreate(payload: CreateProviderRequest) {
    await createMutation.mutateAsync(payload);
    setFormOpen(false);
    setLiveAnnouncement("Provider connection created");
  }

  async function handleUpdate(providerId: string, payload: UpdateProviderRequest) {
    await updateMutation.mutateAsync({ providerId, payload });
    setFormOpen(false);
    setEditTarget(null);
    setLiveAnnouncement("Provider connection updated");
  }

  async function handleToggleEnabled(target: ProviderConnectionRead) {
    setActionError(null);
    setTogglingId(target.id);
    try {
      await updateMutation.mutateAsync({
        providerId: target.id,
        payload: { is_enabled: !target.is_enabled },
      });
    } catch (err) {
      setActionError(getSafeDashboardErrorMessage(err));
    } finally {
      setTogglingId(null);
    }
  }

  async function handleRunCheck(target: ProviderConnectionRead) {
    setActionError(null);
    setCheckingId(target.id);
    try {
      const result = await checkMutation.mutateAsync(target.id);
      setLiveAnnouncement(`Health check for ${target.name} completed: ${result.status}`);
    } catch (err) {
      setActionError(getSafeDashboardErrorMessage(err));
    } finally {
      setCheckingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      setLiveAnnouncement("Provider connection deleted");
    } catch (err) {
      setDeleteError(getSafeDashboardErrorMessage(err));
    }
  }

  async function handleRefresh() {
    await providersQuery.refetch();
    setLiveAnnouncement(`Updated at ${formatUtcShortTime(new Date())}`);
  }

  const columns: Array<TableColumn<ProviderConnectionRead>> = [
    {
      key: "name",
      header: "Provider",
      cell: (row) => (
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-heading break-words [overflow-wrap:anywhere]">
              {row.name}
            </span>
            {!row.is_enabled && <Badge variant="neutral">Disabled</Badge>}
          </div>
          <div className="text-xs text-muted-foreground">
            {formatProviderTypeLabel(row.provider_type)}
          </div>
        </div>
      ),
    },
    {
      key: "endpoint",
      header: "Endpoint / Model",
      cell: (row) => (
        <div className="min-w-0 space-y-0.5">
          <div className="text-xs text-foreground break-words [overflow-wrap:anywhere]">
            {row.base_url ?? "—"}
          </div>
          <div className="text-xs text-muted-foreground break-words [overflow-wrap:anywhere]">
            {row.default_model ? `Model: ${row.default_model}` : "No default model"}
          </div>
        </div>
      ),
    },
    {
      key: "has_api_key",
      header: "API key",
      cell: (row) => (
        <Badge variant={row.has_api_key ? "info" : "neutral"}>
          {row.has_api_key ? "Configured" : "None"}
        </Badge>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => (
        <div className="space-y-0.5">
          <ProviderStatusBadge status={row.latest_status} />
          {row.latest_error_type && (
            <div className="text-xs text-muted-foreground break-words [overflow-wrap:anywhere]">
              {row.latest_error_type}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "last_checked_at",
      header: "Last check (UTC)",
      cell: (row) => (
        <span className="whitespace-nowrap">
          {row.last_checked_at ? formatUtcDateTime(row.last_checked_at) : "Never checked"}
        </span>
      ),
    },
    {
      key: "latency",
      header: "Latency",
      align: "right",
      cell: (row) => <span className="whitespace-nowrap">{formatMs(row.latest_latency_ms)}</span>,
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      cell: (row) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button type="button" variant="secondary" size="sm" onClick={() => setHistoryTarget(row)}>
            History
          </Button>
          {isAdmin && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={checkingId === row.id}
                onClick={() => void handleRunCheck(row)}
              >
                {checkingId === row.id ? "Checking..." : "Run check"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={togglingId === row.id}
                onClick={() => void handleToggleEnabled(row)}
              >
                {row.is_enabled ? "Disable" : "Enable"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => openEditDialog(row)}
              >
                Edit
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteTarget(row);
                }}
              >
                Delete
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const rows = providersQuery.data ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Providers"
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Providers" }]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {isAdmin && (
            <Button type="button" size="sm" onClick={openCreateDialog}>
              <Plus className="size-4" aria-hidden="true" />
              <span>Add provider</span>
            </Button>
          )}
        </div>
        <RefreshMetaControls
          latestUpdatedAt={providersQuery.dataUpdatedAt}
          isFetching={providersQuery.isFetching}
          liveAnnouncement={liveAnnouncement}
          onRefresh={() => void handleRefresh()}
        />
      </div>

      <DemoWorkspaceBanner visible={showDemoBanner} />

      {actionError && (
        <div
          role="alert"
          className="rounded-md border border-danger/40 bg-danger-bg px-4 py-2.5 text-sm font-medium text-danger-fg"
        >
          {actionError}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Provider connections</CardTitle>
          <CardDescription>
            Upstream LLM endpoints, Fernet-encrypted API key status, and health-check monitoring
          </CardDescription>
        </CardHeader>
        <CardContent>
          {providersQuery.isPending && (
            <div className="space-y-3" aria-busy="true" data-testid="providers-page-skeleton">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}

          {!providersQuery.isPending && Boolean(providersQuery.error) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(providersQuery.error)}
              onRetry={() => void providersQuery.refetch()}
            />
          )}

          {!providersQuery.isPending && !providersQuery.error && rows.length === 0 && (
            <EmptyState
              icon={Server}
              headingAs="h2"
              title="No provider connections configured"
              description={
                isAdmin
                  ? "Add an OpenAI-compatible, Gemini, or Ollama endpoint to monitor upstream availability."
                  : "An administrator has not configured any upstream provider connections yet."
              }
            />
          )}

          {!providersQuery.isPending && !providersQuery.error && rows.length > 0 && (
            <SimpleTable
              caption="Provider connections"
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
            />
          )}
        </CardContent>
      </Card>

      <ProviderFormDialog
        open={formOpen}
        target={editTarget}
        submitting={createMutation.isPending || updateMutation.isPending}
        onOpenChange={(next) => {
          setFormOpen(next);
          if (!next) setEditTarget(null);
        }}
        onCreate={handleCreate}
        onUpdate={handleUpdate}
      />

      <DeleteProviderDialog
        target={deleteTarget}
        deleting={deleteMutation.isPending}
        errorMessage={deleteError}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      <ProviderHealthHistoryDialog target={historyTarget} onClose={() => setHistoryTarget(null)} />
    </div>
  );
}
