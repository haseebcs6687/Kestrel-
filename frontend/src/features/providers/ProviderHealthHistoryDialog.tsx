import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { SimpleTable, type TableColumn } from "@/components/common/SimpleTable";
import { Skeleton } from "@/components/common/Skeleton";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { ProviderStatusBadge } from "@/features/providers/ProviderStatusBadge";
import { useProviderHealth } from "@/lib/api/providers";
import { formatMs, formatUtcDateTime } from "@/lib/format";
import type { ProviderConnectionRead, ProviderHealthCheckRead } from "@/lib/types";

interface ProviderHealthHistoryDialogProps {
  target: ProviderConnectionRead | null;
  onClose: () => void;
}

const historyColumns: Array<TableColumn<ProviderHealthCheckRead>> = [
  {
    key: "checked_at",
    header: "Checked (UTC)",
    cell: (row) => <span className="whitespace-nowrap">{formatUtcDateTime(row.checked_at)}</span>,
  },
  {
    key: "status",
    header: "Status",
    cell: (row) => <ProviderStatusBadge status={row.status} />,
  },
  {
    key: "latency",
    header: "Latency",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatMs(row.latency_ms)}</span>,
  },
  {
    key: "error_type",
    header: "Error Type",
    cell: (row) => (
      <span className="text-xs text-muted-foreground break-words [overflow-wrap:anywhere]">
        {row.error_type ?? "—"}
      </span>
    ),
  },
];

export function ProviderHealthHistoryDialog({ target, onClose }: ProviderHealthHistoryDialogProps) {
  const historyQuery = useProviderHealth(target?.id ?? null, 20, target !== null);

  return (
    <Dialog open={target !== null} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {target ? `${target.name} — Health check history` : "Health check history"}
          </DialogTitle>
          <DialogDescription>
            Recent automated and on-demand connectivity checks (times in UTC)
          </DialogDescription>
        </DialogHeader>

        {historyQuery.isPending && (
          <div className="space-y-2" aria-busy="true" data-testid="provider-history-skeleton">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        )}

        {!historyQuery.isPending && Boolean(historyQuery.error) && (
          <ErrorState
            message={getSafeDashboardErrorMessage(historyQuery.error)}
            onRetry={() => void historyQuery.refetch()}
          />
        )}

        {!historyQuery.isPending &&
          !historyQuery.error &&
          (historyQuery.data?.length ?? 0) === 0 && (
            <EmptyState
              headingAs="h3"
              title="No checks recorded yet"
              description="Run an on-demand health check or wait for the scheduled worker cycle."
            />
          )}

        {!historyQuery.isPending && !historyQuery.error && (historyQuery.data?.length ?? 0) > 0 && (
          <SimpleTable
            caption="Recent provider health checks"
            columns={historyColumns}
            rows={historyQuery.data ?? []}
            rowKey={(row) => row.id}
          />
        )}

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
