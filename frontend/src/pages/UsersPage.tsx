import { useState } from "react";
import { Plus, ShieldAlert, Users } from "lucide-react";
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
import { CreateUserDialog } from "@/features/users/CreateUserDialog";
import { ResetPasswordDialog } from "@/features/users/ResetPasswordDialog";
import { useCreateUser, useResetUserPassword, useUpdateUser, useUsers } from "@/lib/api/users";
import { formatUtcDateTime } from "@/lib/format";
import type { CreateUserRequest, UserRead } from "@/lib/types";

export function UsersPage() {
  useDocumentTitle("Users · Kestrel");
  const auth = useOptionalAuth();
  const isAdmin = auth?.user?.role === "admin";
  const currentUserId = auth?.user?.id ?? null;

  const usersQuery = useUsers({ limit: 100, offset: 0 }, isAdmin);
  const createMutation = useCreateUser();
  const updateMutation = useUpdateUser();
  const resetMutation = useResetUserPassword();

  const [createOpen, setCreateOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<UserRead | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Users" }]}
          title="Users"
          description="Manage workspace team members, roles, and access"
        />
        <Card>
          <CardContent className="pt-5">
            <EmptyState
              icon={ShieldAlert}
              headingAs="h2"
              title="Admin access required"
              description="Only workspace administrators can view, invite, modify, or reset user accounts."
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  async function handleCreateUser(payload: CreateUserRequest) {
    setActionError(null);
    const created = await createMutation.mutateAsync(payload);
    createMutation.reset();
    setCreateOpen(false);
    setLiveMessage(`User "${created.email}" created.`);
  }

  async function handleToggleRole(user: UserRead) {
    const nextRole = user.role === "admin" ? "viewer" : "admin";
    setActionError(null);
    setUpdatingId(user.id);
    try {
      await updateMutation.mutateAsync({
        userId: user.id,
        payload: { role: nextRole },
      });
      setLiveMessage(`Updated role for ${user.email} to ${nextRole}.`);
    } catch (err) {
      setActionError(getSafeDashboardErrorMessage(err));
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleToggleActive(user: UserRead) {
    setActionError(null);
    setUpdatingId(user.id);
    try {
      await updateMutation.mutateAsync({
        userId: user.id,
        payload: { is_active: !user.is_active },
      });
      setLiveMessage(user.is_active ? `Deactivated ${user.email}.` : `Activated ${user.email}.`);
    } catch (err) {
      setActionError(getSafeDashboardErrorMessage(err));
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleResetPasswordConfirm(userId: string, newPassword: string) {
    setActionError(null);
    await resetMutation.mutateAsync({
      userId,
      payload: { new_password: newPassword },
    });
    resetMutation.reset();
    const targetEmail = resetTarget?.email ?? "user";
    setResetTarget(null);
    setLiveMessage(`Password reset for ${targetEmail} and active sessions revoked.`);
  }

  const columns: Array<TableColumn<UserRead>> = [
    {
      key: "email",
      header: "User",
      cell: (row) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-heading break-words [overflow-wrap:anywhere]">
            {row.email}
          </span>
          {currentUserId === row.id && <Badge variant="outline">You</Badge>}
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      cell: (row) => (
        <Badge variant={row.role === "admin" ? "info" : "neutral"}>
          {row.role === "admin" ? "Admin" : "Viewer"}
        </Badge>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => (
        <Badge variant={row.is_active ? "success" : "neutral"}>
          {row.is_active ? "Active" : "Inactive"}
        </Badge>
      ),
    },
    {
      key: "created_at",
      header: "Created (UTC)",
      cell: (row) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatUtcDateTime(row.created_at)}
        </span>
      ),
    },
    {
      key: "last_login_at",
      header: "Last login (UTC)",
      cell: (row) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {row.last_login_at ? formatUtcDateTime(row.last_login_at) : "Never"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      cell: (row) => {
        const busy = updatingId === row.id;
        return (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void handleToggleRole(row)}
            >
              {row.role === "admin" ? "Make viewer" : "Make admin"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void handleToggleActive(row)}
            >
              {row.is_active ? "Deactivate" : "Activate"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setActionError(null);
                setResetTarget(row);
              }}
            >
              Reset password
            </Button>
          </div>
        );
      },
    },
  ];

  const rows = usersQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Users" }]}
        title="Users"
        description="Manage workspace user accounts, roles, activation state, and password resets."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <RefreshMetaControls
              latestUpdatedAt={usersQuery.dataUpdatedAt}
              isFetching={usersQuery.isFetching}
              liveAnnouncement=""
              onRefresh={() => void usersQuery.refetch()}
            />
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setActionError(null);
                setCreateOpen(true);
              }}
            >
              <Plus className="size-4" aria-hidden="true" />
              New user
            </Button>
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
        <p
          role="alert"
          className="rounded-md border border-danger/40 bg-danger-bg px-4 py-2.5 text-sm font-medium text-danger-fg"
        >
          {actionError}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Workspace users</CardTitle>
          <CardDescription>
            Role changes and deactivation enforce workspace locks so at least one active admin
            remains.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {usersQuery.isPending ? (
            <div className="space-y-3" aria-label="Loading users">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : usersQuery.isError ? (
            <ErrorState
              message={getSafeDashboardErrorMessage(usersQuery.error)}
              onRetry={() => void usersQuery.refetch()}
            />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={Users}
              headingAs="h2"
              title="No users found"
              description="Create a workspace user to grant access."
            />
          ) : (
            <SimpleTable
              caption="Workspace users"
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
            />
          )}
        </CardContent>
      </Card>

      <CreateUserDialog
        open={createOpen}
        submitting={createMutation.isPending}
        onOpenChange={(next) => {
          setCreateOpen(next);
          if (!next) createMutation.reset();
        }}
        onCreate={handleCreateUser}
      />

      <ResetPasswordDialog
        target={resetTarget}
        submitting={resetMutation.isPending}
        onCancel={() => {
          setResetTarget(null);
          resetMutation.reset();
        }}
        onConfirm={handleResetPasswordConfirm}
      />
    </div>
  );
}
