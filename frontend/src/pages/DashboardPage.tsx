import { Activity, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { useOptionalAuth } from "@/app/auth";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { EmptyState } from "@/components/common/EmptyState";
import { RangeTabs, type RangeOption } from "@/components/common/RangeTabs";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  KpiRow,
  LatencyAndModelsRow,
  RecentRequestsCard,
  RequestsAndProviderRow,
  type EventStatusFilter,
} from "@/features/dashboard";
import { isDemoWorkspace, parseRange } from "@/lib/analytics/range";
import {
  useAnalyticsBreakdown,
  useAnalyticsSummary,
  useAnalyticsTimeseries,
  useHasAnyEvents,
  useRecentUsageEvents,
} from "@/lib/api/analytics";
import { formatUtcShortTime, formatUtcTime } from "@/lib/format";

export function DashboardPage() {
  useDocumentTitle("Dashboard · Kestrel");
  const auth = useOptionalAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [statusFilter, setStatusFilter] = useState<EventStatusFilter>("all");
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const range = parseRange(searchParams.get("range"));
  const showDemoBanner = isDemoWorkspace(auth?.workspace?.slug);

  const hasAnyEventsQuery = useHasAnyEvents(true);
  const summaryQuery = useAnalyticsSummary(range, true);
  const timeseriesQuery = useAnalyticsTimeseries(range, true);
  const providersQuery = useAnalyticsBreakdown(range, "provider", "requests", 5, true);
  const modelsQuery = useAnalyticsBreakdown(range, "model", "requests", 5, true);
  const recentEventsQuery = useRecentUsageEvents(
    {
      limit: 10,
      status: statusFilter === "all" ? undefined : statusFilter,
    },
    true,
  );

  const isAnyFetching =
    manualRefreshing ||
    summaryQuery.isFetching ||
    timeseriesQuery.isFetching ||
    providersQuery.isFetching ||
    modelsQuery.isFetching ||
    recentEventsQuery.isFetching;

  const latestUpdatedAt = Math.max(
    summaryQuery.dataUpdatedAt,
    timeseriesQuery.dataUpdatedAt,
    providersQuery.dataUpdatedAt,
    modelsQuery.dataUpdatedAt,
    recentEventsQuery.dataUpdatedAt,
  );

  function handleRangeChange(nextRange: RangeOption) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("range", nextRange);
      return next;
    });
  }

  async function handleRefresh() {
    setManualRefreshing(true);
    try {
      await Promise.all([
        hasAnyEventsQuery.refetch(),
        summaryQuery.refetch(),
        timeseriesQuery.refetch(),
        providersQuery.refetch(),
        modelsQuery.refetch(),
        recentEventsQuery.refetch(),
      ]);
      setLiveAnnouncement(`Updated at ${formatUtcShortTime(new Date())}`);
    } finally {
      setManualRefreshing(false);
    }
  }

  const showOnboarding =
    !summaryQuery.isError &&
    hasAnyEventsQuery.isSuccess &&
    hasAnyEventsQuery.data === false &&
    (!summaryQuery.data || summaryQuery.data.current.requests === 0);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Dashboard"
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Dashboard" }]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangeTabs value={range} onChange={handleRangeChange} />
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-muted-foreground tabular-nums">
            {latestUpdatedAt > 0
              ? `Last updated ${formatUtcTime(latestUpdatedAt)}`
              : "Loading UTC metrics..."}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void handleRefresh()}
            disabled={isAnyFetching}
          >
            <RefreshCw
              className={isAnyFetching ? "size-3.5 animate-spin" : "size-3.5"}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </Button>
          <div role="status" aria-live="polite" className="sr-only">
            {liveAnnouncement}
          </div>
        </div>
      </div>

      {showDemoBanner && (
        <div
          role="status"
          className="rounded-md border border-border bg-info-bg px-4 py-2.5 text-sm font-medium text-info-fg"
        >
          Sample data — this is a demo workspace
        </div>
      )}

      {showOnboarding ? (
        <Card>
          <CardContent className="pt-5">
            <EmptyState
              icon={Activity}
              headingAs="h2"
              title="No telemetry yet"
              description="Create an API key and send events following docs/INGEST_API.md in the repository. The API Keys page arrives in a later milestone."
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          <KpiRow
            summary={summaryQuery.data}
            summaryPending={summaryQuery.isPending}
            summaryError={summaryQuery.error}
            onRetrySummary={() => void summaryQuery.refetch()}
            timeseries={timeseriesQuery.data}
          />

          <RequestsAndProviderRow
            timeseries={timeseriesQuery.data}
            timeseriesPending={timeseriesQuery.isPending}
            timeseriesError={timeseriesQuery.error}
            onRetryTimeseries={() => void timeseriesQuery.refetch()}
            providers={providersQuery.data}
            providersPending={providersQuery.isPending}
            providersError={providersQuery.error}
            onRetryProviders={() => void providersQuery.refetch()}
          />

          <LatencyAndModelsRow
            summary={summaryQuery.data}
            timeseries={timeseriesQuery.data}
            timeseriesPending={timeseriesQuery.isPending}
            timeseriesError={timeseriesQuery.error}
            onRetryTimeseries={() => void timeseriesQuery.refetch()}
            models={modelsQuery.data}
            modelsPending={modelsQuery.isPending}
            modelsError={modelsQuery.error}
            onRetryModels={() => void modelsQuery.refetch()}
          />

          <RecentRequestsCard
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            events={recentEventsQuery.data}
            eventsPending={recentEventsQuery.isPending}
            eventsError={recentEventsQuery.error}
            onRetryEvents={() => void recentEventsQuery.refetch()}
          />
        </div>
      )}
    </div>
  );
}
