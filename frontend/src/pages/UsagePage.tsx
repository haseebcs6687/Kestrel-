import { useState, type FormEvent } from "react";
import { Activity } from "lucide-react";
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
import { EventStatusTabs, type EventStatusFilter } from "@/features/dashboard/EventStatusTabs";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import {
  USAGE_DATE_RANGE_OPTIONS,
  filterUsageEventsByDateRange,
  type UsageDateRangeFilter,
} from "@/features/usage/usageFilters";
import { isDemoWorkspace } from "@/lib/analytics/range";
import { useUsageEvents } from "@/lib/api/analytics";
import {
  formatInteger,
  formatMs,
  formatOptionalUsd,
  formatUtcDateTime,
  formatUtcShortTime,
} from "@/lib/format";
import type { UsageEventRead } from "@/lib/types";
import { cn } from "@/lib/utils";

const USAGE_PAGE_SIZE = 25;

const usageEventColumns: Array<TableColumn<UsageEventRead>> = [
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
        <Badge variant={isSuccess ? "success" : "danger"}>{isSuccess ? "Success" : "Failed"}</Badge>
      );
    },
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
  {
    key: "cost",
    header: "Cost",
    align: "right",
    cell: (row) => (
      <span className="whitespace-nowrap">{formatOptionalUsd(row.estimated_cost_usd)}</span>
    ),
  },
];

export function UsagePage() {
  useDocumentTitle("Usage · Kestrel");
  const auth = useOptionalAuth();
  const showDemoBanner = isDemoWorkspace(auth?.workspace?.slug);

  const [statusFilter, setStatusFilter] = useState<EventStatusFilter>("all");
  const [dateRange, setDateRange] = useState<UsageDateRangeFilter>("all");
  const [draftProvider, setDraftProvider] = useState("");
  const [draftModel, setDraftModel] = useState("");
  const [draftAppName, setDraftAppName] = useState("");
  const [appliedFilters, setAppliedFilters] = useState({
    provider: "",
    model: "",
    appName: "",
  });
  const [page, setPage] = useState(0);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  const eventsQuery = useUsageEvents({
    limit: USAGE_PAGE_SIZE + 1,
    offset: page * USAGE_PAGE_SIZE,
    status: statusFilter === "all" ? undefined : statusFilter,
    provider: appliedFilters.provider || undefined,
    model: appliedFilters.model || undefined,
    appName: appliedFilters.appName || undefined,
  });

  const rawEvents = eventsQuery.data ?? [];
  const hasNextPage = rawEvents.length > USAGE_PAGE_SIZE;
  const pageEvents = rawEvents.slice(0, USAGE_PAGE_SIZE);
  const filteredEvents = filterUsageEventsByDateRange(pageEvents, dateRange);

  const hasActiveFilters =
    statusFilter !== "all" ||
    dateRange !== "all" ||
    appliedFilters.provider.length > 0 ||
    appliedFilters.model.length > 0 ||
    appliedFilters.appName.length > 0;

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedFilters({
      provider: draftProvider.trim(),
      model: draftModel.trim(),
      appName: draftAppName.trim(),
    });
    setPage(0);
  }

  function handleClearFilters() {
    setStatusFilter("all");
    setDateRange("all");
    setDraftProvider("");
    setDraftModel("");
    setDraftAppName("");
    setAppliedFilters({ provider: "", model: "", appName: "" });
    setPage(0);
  }

  function handleStatusChange(next: EventStatusFilter) {
    setStatusFilter(next);
    setPage(0);
  }

  function handleDateRangeChange(next: UsageDateRangeFilter) {
    setDateRange(next);
    setPage(0);
  }

  async function handleRefresh() {
    await eventsQuery.refetch();
    setLiveAnnouncement(`Updated at ${formatUtcShortTime(new Date())}`);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Usage"
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Usage" }]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Date range filter"
          className="inline-flex items-center rounded-md border border-border bg-muted p-0.5"
        >
          {USAGE_DATE_RANGE_OPTIONS.map((opt) => {
            const active = dateRange === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => handleDateRangeChange(opt.value)}
                className={cn(
                  "rounded-sm px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-card text-heading shadow-xs"
                    : "text-muted-foreground hover:text-heading",
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <RefreshMetaControls
          latestUpdatedAt={eventsQuery.dataUpdatedAt}
          isFetching={eventsQuery.isFetching}
          liveAnnouncement={liveAnnouncement}
          onRefresh={() => void handleRefresh()}
        />
      </div>

      <DemoWorkspaceBanner visible={showDemoBanner} />

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Usage events</CardTitle>
            <CardDescription>
              Paginated workspace telemetry feed (exact-match text filters; times in UTC)
            </CardDescription>
          </div>
          <EventStatusTabs value={statusFilter} onChange={handleStatusChange} />
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={handleApplyFilters}
            className="grid grid-cols-1 gap-3 rounded-md border border-border bg-muted/40 p-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="space-y-1">
              <label
                htmlFor="usage-filter-provider"
                className="block text-xs font-medium text-muted-foreground"
              >
                Provider
              </label>
              <input
                id="usage-filter-provider"
                type="text"
                value={draftProvider}
                onChange={(e) => setDraftProvider(e.target.value)}
                placeholder="Exact provider (e.g. openai)"
                className="h-9 w-full rounded-sm border border-border bg-card px-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="usage-filter-model"
                className="block text-xs font-medium text-muted-foreground"
              >
                Model
              </label>
              <input
                id="usage-filter-model"
                type="text"
                value={draftModel}
                onChange={(e) => setDraftModel(e.target.value)}
                placeholder="Exact model name"
                className="h-9 w-full rounded-sm border border-border bg-card px-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="usage-filter-app"
                className="block text-xs font-medium text-muted-foreground"
              >
                App name
              </label>
              <input
                id="usage-filter-app"
                type="text"
                value={draftAppName}
                onChange={(e) => setDraftAppName(e.target.value)}
                placeholder="Exact app name"
                className="h-9 w-full rounded-sm border border-border bg-card px-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="flex items-end gap-2">
              <Button type="submit" size="sm">
                Apply filters
              </Button>
              {hasActiveFilters && (
                <Button type="button" variant="secondary" size="sm" onClick={handleClearFilters}>
                  Clear
                </Button>
              )}
            </div>
          </form>

          {eventsQuery.isPending && (
            <div className="space-y-3" aria-busy="true" data-testid="usage-events-skeleton">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}

          {!eventsQuery.isPending && Boolean(eventsQuery.error) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(eventsQuery.error)}
              onRetry={() => void eventsQuery.refetch()}
            />
          )}

          {!eventsQuery.isPending && !eventsQuery.error && filteredEvents.length === 0 && (
            <EmptyState
              icon={Activity}
              headingAs="h2"
              title={hasActiveFilters ? "No matching usage events" : "No usage events yet"}
              description={
                hasActiveFilters
                  ? "Adjust or clear the status, provider, model, app name, or date range filters."
                  : "Send telemetry events via POST /api/v1/ingest/events using a workspace API key."
              }
            />
          )}

          {!eventsQuery.isPending && !eventsQuery.error && filteredEvents.length > 0 && (
            <div className="space-y-3">
              <SimpleTable
                caption="Usage events"
                columns={usageEventColumns}
                rows={filteredEvents}
                rowKey={(row) => String(row.id)}
              />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  Page {page + 1} · Showing {formatInteger(filteredEvents.length)} events
                  {dateRange !== "all" ? ` within ${dateRange}` : ""}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={page === 0 || eventsQuery.isFetching}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setPage((p) => p + 1)}
                    disabled={!hasNextPage || eventsQuery.isFetching}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
