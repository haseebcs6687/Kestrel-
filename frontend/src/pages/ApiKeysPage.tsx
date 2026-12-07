import { useState } from "react";
import { KeyRound, Plus, ShieldAlert } from "lucide-react";
import { useOptionalAuth } from "@/app/auth";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { SimpleTable, type TableColumn } from "@/components/common/SimpleTable";
import { Skeleton } from "@/components/common/Skeleton";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CreateApiKeyDialog } from "@/features/api-keys/CreateApiKeyDialog";
import { RevealApiKeyDialog } from "@/features/api-keys/RevealApiKeyDialog";
import { RevokeApiKeyDialog } from "@/features/api-keys/RevokeApiKeyDialog";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { useApiKeys, useCreateApiKey, useRevokeApiKey } from "@/lib/api/apiKeys";
import { formatUtcDateTime } from "@/lib/format";
import type { ApiKeyCreatedResponse, ApiKeyRead } from "@/lib/types";

export function ApiKeysPage() {
  useDocumentTitle("API Keys · Kestrel");
  const auth = useOptionalAuth();
  const isAdmin = auth?.user?.role === "admin";

  const keysQuery = useApiKeys(isAdmin);
  const createMutation = useCreateApiKey();
  const revokeMutation = useRevokeApiKey();

  const [createOpen, setCreateOpen] = useState(false);
  const [revealedKey, setRevealedKey] = useState<ApiKeyCreatedResponse | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyRead | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "API Keys" }]}
          title="API Keys"
          description="Manage workspace ingestion API keys"
        />
        <Card>
          <CardContent className="pt-5">
            <EmptyState
              icon={ShieldAlert}
              headingAs="h2"
              title="Admin access required"
              description="Only workspace administrators can view, create, or revoke API keys."
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  async function handleCreateKey(name: string) {
    const created = await createMutation.mutateAsync({ name });
    setCreateOpen(false);
    setRevealedKey(created);
  }

  function handleCloseReveal() {
    setRevealedKey(null);
    createMutation.reset();
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return;
    setRevokeError(null);
    try {
      await revokeMutation.mutateAsync(revokeTarget.id);
      setRevokeTarget(null);
    } catch (err) {
      setRevokeError(getSafeDashboardErrorMessage(err));
    }
  }

  const columns: Array<TableColumn<ApiKeyRead>> = [
    {
      key: "name",
      header: "Name",
      cell: (row) => (
        <span className="font-medium text-heading break-words [overflow-wrap:anywhere]">
          {row.name}
        </span>
      ),
    },
    {
      key: "prefix",
      header: "Prefix",
      cell: (row) => (
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-heading">
          {row.key_prefix}…
        </code>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => (
        <Badge variant={row.revoked_at ? "neutral" : "success"}>
          {row.revoked_at ? "Revoked" : "Active"}
        </Badge>
      ),
    },
    {
      key: "created_at",
      header: "Created (UTC)",
      cell: (row) => <span className="whitespace-nowrap">{formatUtcDateTime(row.created_at)}</span>,
    },
    {
      key: "last_used_at",
      header: "Last used (UTC)",
      cell: (row) => (
        <span className="whitespace-nowrap">
          {row.last_used_at ? formatUtcDateTime(row.last_used_at) : "Never"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      cell: (row) =>
        row.revoked_at ? (
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            Revoked {formatUtcDateTime(row.revoked_at)}
          </span>
        ) : (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => {
              setRevokeError(null);
              setRevokeTarget(row);
            }}
          >
            Revoke
          </Button>
        ),
    },
  ];

  const rows = keysQuery.data ?? [];
  const isEmpty = !keysQuery.isPending && !keysQuery.error && rows.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "API Keys" }]}
        title="API Keys"
        description="Manage workspace-scoped X-API-Key credentials for telemetry ingestion"
        actions={
          <Button type="button" variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden="true" />
            <span>Create API key</span>
          </Button>
        }
      />

      <Card>
        <CardContent className="pt-5">
          {keysQuery.isPending && (
            <div className="space-y-3" aria-busy="true" data-testid="api-keys-skeleton">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}

          {!keysQuery.isPending && Boolean(keysQuery.error) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(keysQuery.error)}
              onRetry={() => void keysQuery.refetch()}
            />
          )}

          {isEmpty && (
            <EmptyState
              icon={KeyRound}
              headingAs="h2"
              title="No API keys yet"
              description="Create an API key to authenticate POST /api/v1/ingest/events requests from your services."
              action={
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => setCreateOpen(true)}
                >
                  Create API key
                </Button>
              }
            />
          )}

          {!keysQuery.isPending && !keysQuery.error && !isEmpty && (
            <SimpleTable
              caption="Workspace API keys"
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
            />
          )}
        </CardContent>
      </Card>

      <CreateApiKeyDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        submitting={createMutation.isPending}
        onCreate={handleCreateKey}
      />

      <RevealApiKeyDialog createdKey={revealedKey} onClose={handleCloseReveal} />

      <RevokeApiKeyDialog
        target={revokeTarget}
        revoking={revokeMutation.isPending}
        errorMessage={revokeError}
        onCancel={() => {
          setRevokeError(null);
          setRevokeTarget(null);
        }}
        onConfirm={handleConfirmRevoke}
      />
    </div>
  );
}
