import { Activity } from "lucide-react";
import { useState } from "react";
import { useOptionalAuth } from "@/app/auth";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { AnalyticsRangeToolbar, DemoWorkspaceBanner } from "@/components/common/AnalyticsToolbar";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import {
  KpiRow,
  LatencyAndModelsRow,
  RecentRequestsCard,
  RequestsAndProviderRow,
  type EventStatusFilter,
} from "@/features/dashboard";
import { isDemoWorkspace } from "@/lib/analytics/range";
import { useUrlRange } from "@/lib/analytics/useUrlRange";
import {
  useAnalyticsBreakdown,
  useAnalyticsSummary,
  useAnalyticsTimeseries,
  useHasAnyEvents,
  useRecentUsageEvents,
} from "@/lib/api/analytics";
import { formatUtcShortTime } from "@/lib/format";

export function DashboardPage() {
  useDocumentTitle("Dashboard · Kestrel");
  const auth = useOptionalAuth();
  const [range, setRange] = useUrlRange();
  const [statusFilter, setStatusFilter] = useState<EventStatusFilter>("all");
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [manualRefreshing, setManualRefreshing] = useState(false);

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

      <AnalyticsRangeToolbar
        range={range}
        onRangeChange={setRange}
        latestUpdatedAt={latestUpdatedAt}
        isFetching={isAnyFetching}
        liveAnnouncement={liveAnnouncement}
        onRefresh={() => void handleRefresh()}
      />

      <DemoWorkspaceBanner visible={showDemoBanner} />

      {showOnboarding ? (
        <Card>
          <CardContent className="pt-5">
            <EmptyState
              icon={Activity}
              headingAs="h2"
              title="No telemetry yet"
              description="Create an API key and send events following docs/INGEST_API.md in the repository. Manage keys on the API Keys page."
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
