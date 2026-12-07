import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { SimpleTable, type TableColumn } from "@/components/common/SimpleTable";
import { Skeleton } from "@/components/common/Skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EventStatusTabs, type EventStatusFilter } from "@/features/dashboard/EventStatusTabs";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { formatInteger, formatMs, formatUsd, formatUtcDateTime } from "@/lib/format";
import type { UsageEventRead } from "@/lib/types";

interface RecentRequestsCardProps {
  statusFilter: EventStatusFilter;
  onStatusFilterChange: (next: EventStatusFilter) => void;
  events: UsageEventRead[] | undefined;
  eventsPending: boolean;
  eventsError: unknown;
  onRetryEvents: () => void;
}

const recentEventColumns: Array<TableColumn<UsageEventRead>> = [
  {
    key: "occurred_at",
    header: "Time (UTC)",
    cell: (row) => <span className="whitespace-nowrap">{formatUtcDateTime(row.occurred_at)}</span>,
  },
  {
    key: "app_name",
    header: "App",
    cell: (row) => (
      <span className="font-medium text-heading break-words [overflow-wrap:anywhere]">
        {row.app_name}
      </span>
    ),
  },
  {
    key: "provider_model",
    header: "Provider / Model",
    cell: (row) => (
      <span className="break-words [overflow-wrap:anywhere]">
        {row.provider} / {row.model}
      </span>
    ),
  },
  {
    key: "tokens",
    header: "Tokens (in / out)",
    align: "right",
    cell: (row) => (
      <span className="whitespace-nowrap">
        {formatInteger(row.input_tokens)} / {formatInteger(row.output_tokens)}
      </span>
    ),
  },
  {
    key: "latency",
    header: "Latency",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatMs(row.latency_ms)}</span>,
  },
  {
    key: "status",
    header: "Status",
    cell: (row) => {
      const isSuccess = row.status === "success";
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={isSuccess ? "success" : "danger"}>
            {isSuccess ? "Success" : "Error"}
          </Badge>
          {!isSuccess && row.error_type && (
            <span className="text-xs text-muted-foreground">{row.error_type}</span>
          )}
        </div>
      );
    },
  },
  {
    key: "cost",
    header: "Cost",
    align: "right",
    cell: (row) => (row.estimated_cost_usd === null ? "—" : formatUsd(row.estimated_cost_usd)),
  },
];

export function RecentRequestsCard({
  statusFilter,
  onStatusFilterChange,
  events,
  eventsPending,
  eventsError,
  onRetryEvents,
}: RecentRequestsCardProps) {
  const rows = events ?? [];
  const isEmpty = !eventsPending && !eventsError && rows.length === 0;

  return (
    <section aria-label="Recent requests">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Recent requests</CardTitle>
            <CardDescription>Latest telemetry events (times in UTC)</CardDescription>
          </div>
          <EventStatusTabs value={statusFilter} onChange={onStatusFilterChange} />
        </CardHeader>
        <CardContent>
          {eventsPending && (
            <div className="space-y-3" aria-busy="true" data-testid="recent-events-skeleton">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          )}
          {!eventsPending && Boolean(eventsError) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(eventsError)}
              onRetry={onRetryEvents}
            />
          )}
          {isEmpty && (
            <EmptyState
              headingAs="h3"
              title="No events in this range."
              description="Try 7d or 30d."
            />
          )}
          {!eventsPending && !eventsError && !isEmpty && (
            <SimpleTable
              caption="Recent requests"
              columns={recentEventColumns}
              rows={rows}
              rowKey={(row) => String(row.id)}
            />
          )}
        </CardContent>
      </Card>
    </section>
  );
}
