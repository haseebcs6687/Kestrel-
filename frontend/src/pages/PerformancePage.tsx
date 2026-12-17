import { Suspense, lazy, useState } from "react";
import { Clock } from "lucide-react";
import { useOptionalAuth } from "@/app/auth";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { AnalyticsRangeToolbar, DemoWorkspaceBanner } from "@/components/common/AnalyticsToolbar";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { SimpleTable, type TableColumn } from "@/components/common/SimpleTable";
import { Skeleton } from "@/components/common/Skeleton";
import { StatCard } from "@/components/common/StatCard";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { selectSparklinePoints } from "@/features/dashboard/KpiRow";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import {
  aggregateErrorTypes,
  formatLatencyBucketLabel,
  type ErrorTypeSummaryRow,
} from "@/features/performance/performanceChartOptions";
import { isDemoWorkspace } from "@/lib/analytics/range";
import { useUrlRange } from "@/lib/analytics/useUrlRange";
import {
  useAnalyticsSummary,
  useAnalyticsTimeseries,
  useLatencyDistribution,
  useRecentUsageEvents,
} from "@/lib/api/analytics";
import {
  deltaFor,
  formatInteger,
  formatMs,
  formatPercent,
  formatUtcDateTime,
  formatUtcShortTime,
} from "@/lib/format";
import type { TimeseriesPoint } from "@/lib/types";

const LazyLatencyDistributionChart = lazy(() =>
  import("@/features/performance/LatencyDistributionChart").then((m) => ({
    default: m.LatencyDistributionChart,
  })),
);

const LazyLatencyTimeseriesChart = lazy(() =>
  import("@/features/dashboard/LatencyTimeseriesChart").then((m) => ({
    default: m.LatencyTimeseriesChart,
  })),
);

const LazyErrorsTimeseriesChart = lazy(() =>
  import("@/features/performance/ErrorsTimeseriesChart").then((m) => ({
    default: m.ErrorsTimeseriesChart,
  })),
);

function toBadgeDelta(descriptor: ReturnType<typeof deltaFor>) {
  if (descriptor.kind === "value" || descriptor.kind === "new") {
    return {
      value: descriptor.value,
      direction: descriptor.direction,
      polarity: descriptor.polarity,
    };
  }
  return undefined;
}

function extractNumericLatency(
  points: TimeseriesPoint[],
  metricField: "p50_latency_ms" | "p95_latency_ms" | "p99_latency_ms",
): number[] {
  return points
    .map((pt) => pt[metricField])
    .filter((value): value is number => value !== null && Number.isFinite(value));
}

const errorTypeColumns: Array<TableColumn<ErrorTypeSummaryRow>> = [
  {
    key: "error_type",
    header: "Error Type",
    cell: (row) => (
      <span className="font-medium text-heading break-words [overflow-wrap:anywhere]">
        {row.errorType}
      </span>
    ),
  },
  {
    key: "count",
    header: "Count",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatInteger(row.count)}</span>,
  },
  {
    key: "share",
    header: "Share",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatPercent(row.share, 1)}</span>,
  },
  {
    key: "providers",
    header: "Providers",
    cell: (row) => (
      <span className="text-xs text-muted-foreground break-words [overflow-wrap:anywhere]">
        {row.providers}
      </span>
    ),
  },
  {
    key: "latest",
    header: "Latest (UTC)",
    cell: (row) => (
      <span className="whitespace-nowrap">{formatUtcDateTime(row.latestOccurredAt)}</span>
    ),
  },
];

export function PerformancePage() {
  useDocumentTitle("Performance · Kestrel");
  const auth = useOptionalAuth();
  const [range, setRange] = useUrlRange();
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const showDemoBanner = isDemoWorkspace(auth?.workspace?.slug);

  const summaryQuery = useAnalyticsSummary(range, true);
  const timeseriesQuery = useAnalyticsTimeseries(range, true);
  const distributionQuery = useLatencyDistribution(range, true);
  const recentErrorsQuery = useRecentUsageEvents({ limit: 100, status: "error" }, true);

  const isAnyFetching =
    manualRefreshing ||
    summaryQuery.isFetching ||
    timeseriesQuery.isFetching ||
    distributionQuery.isFetching ||
    recentErrorsQuery.isFetching;

  const latestUpdatedAt = Math.max(
    summaryQuery.dataUpdatedAt,
    timeseriesQuery.dataUpdatedAt,
    distributionQuery.dataUpdatedAt,
    recentErrorsQuery.dataUpdatedAt,
  );

  async function handleRefresh() {
    setManualRefreshing(true);
    try {
      await Promise.all([
        summaryQuery.refetch(),
        timeseriesQuery.refetch(),
        distributionQuery.refetch(),
        recentErrorsQuery.refetch(),
      ]);
      setLiveAnnouncement(`Updated at ${formatUtcShortTime(new Date())}`);
    } finally {
      setManualRefreshing(false);
    }
  }

  const current = summaryQuery.data?.current;
  const previous = summaryQuery.data?.previous;
  const sparklinePoints = selectSparklinePoints(timeseriesQuery.data?.points ?? []);
  const p50Spark = extractNumericLatency(sparklinePoints, "p50_latency_ms");
  const p95Spark = extractNumericLatency(sparklinePoints, "p95_latency_ms");
  const p99Spark = extractNumericLatency(sparklinePoints, "p99_latency_ms");
  const errorsSpark = sparklinePoints.map((pt) => pt.errors);

  const points = timeseriesQuery.data?.points ?? [];
  const totalRequests = points.reduce((acc, p) => acc + p.requests, 0);
  const totalErrorsInSeries = points.reduce((acc, p) => acc + p.errors, 0);
  const hasAnyLatencyPoint = points.some(
    (p) => p.p50_latency_ms !== null || p.p95_latency_ms !== null || p.p99_latency_ms !== null,
  );
  const isLatencyTimeseriesEmpty =
    !timeseriesQuery.isPending &&
    !timeseriesQuery.error &&
    (totalRequests === 0 || !hasAnyLatencyPoint);
  const isErrorsTimeseriesEmpty =
    !timeseriesQuery.isPending && !timeseriesQuery.error && totalErrorsInSeries === 0;

  const distribution = distributionQuery.data;
  const isDistributionEmpty =
    !distributionQuery.isPending &&
    !distributionQuery.error &&
    (!distribution || distribution.successful_requests === 0);

  const errorTypeRows = aggregateErrorTypes(recentErrorsQuery.data ?? []);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Performance"
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Performance" }]}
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

      <section
        aria-label="Performance metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {summaryQuery.isPending ? (
          <>
            <StatCard label="p50 latency" value="—" loading />
            <StatCard label="p95 latency" value="—" loading />
            <StatCard label="p99 latency" value="—" loading />
            <StatCard label="Error rate" value="—" loading />
          </>
        ) : summaryQuery.error ? (
          <Card className="sm:col-span-2 xl:col-span-4">
            <CardContent className="pt-5">
              <ErrorState
                message={getSafeDashboardErrorMessage(summaryQuery.error)}
                onRetry={() => void summaryQuery.refetch()}
              />
            </CardContent>
          </Card>
        ) : (
          <>
            <StatCard
              label="p50 latency"
              value={formatMs(current?.p50_latency_ms ?? null)}
              delta={
                current && previous
                  ? toBadgeDelta(
                      deltaFor("latency", current.p50_latency_ms, previous.p50_latency_ms),
                    )
                  : undefined
              }
              subText="Successful requests only"
              sparkline={
                p50Spark.length > 0 ? { data: p50Spark, ariaLabel: "p50 latency trend" } : undefined
              }
            />

            <StatCard
              label="p95 latency"
              value={formatMs(current?.p95_latency_ms ?? null)}
              delta={
                current && previous
                  ? toBadgeDelta(
                      deltaFor("latency", current.p95_latency_ms, previous.p95_latency_ms),
                    )
                  : undefined
              }
              subText={`Avg latency ${formatMs(current?.avg_latency_ms ?? null)}`}
              sparkline={
                p95Spark.length > 0 ? { data: p95Spark, ariaLabel: "p95 latency trend" } : undefined
              }
            />

            <StatCard
              label="p99 latency"
              value={formatMs(current?.p99_latency_ms ?? null)}
              delta={
                current && previous
                  ? toBadgeDelta(
                      deltaFor("latency", current.p99_latency_ms, previous.p99_latency_ms),
                    )
                  : undefined
              }
              subText="Tail latency (successful)"
              sparkline={
                p99Spark.length > 0 ? { data: p99Spark, ariaLabel: "p99 latency trend" } : undefined
              }
            />

            <StatCard
              label="Error rate"
              value={formatPercent(current?.error_rate ?? 0, 2)}
              delta={
                current && previous
                  ? toBadgeDelta(deltaFor("error_rate", current.error_rate, previous.error_rate))
                  : undefined
              }
              subText={
                current
                  ? `${formatInteger(current.errors)} of ${formatInteger(current.requests)} requests failed`
                  : undefined
              }
              sparkline={
                errorsSpark.length > 0
                  ? { data: errorsSpark, ariaLabel: "Error count trend", tone: "danger" }
                  : undefined
              }
            />
          </>
        )}
      </section>

      <section aria-label="Latency analysis" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Latency distribution</CardTitle>
            <CardDescription>
              {distribution
                ? `${formatInteger(distribution.successful_requests)} successful requests · p50 ${formatMs(current?.p50_latency_ms ?? null)}, p95 ${formatMs(current?.p95_latency_ms ?? null)}, p99 ${formatMs(current?.p99_latency_ms ?? null)}`
                : "Fixed-edge latency histogram over successful requests"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {distributionQuery.isPending && (
              <div aria-busy="true" data-testid="latency-distribution-skeleton">
                <Skeleton className="h-64 w-full" />
              </div>
            )}
            {!distributionQuery.isPending && Boolean(distributionQuery.error) && (
              <ErrorState
                message={getSafeDashboardErrorMessage(distributionQuery.error)}
                onRetry={() => void distributionQuery.refetch()}
              />
            )}
            {isDistributionEmpty && (
              <EmptyState
                icon={Clock}
                headingAs="h3"
                title="No successful requests in this range"
                description="Try 7d or 30d to inspect latency distribution."
              />
            )}
            {!distributionQuery.isPending &&
              !distributionQuery.error &&
              !isDistributionEmpty &&
              distribution && (
                <div>
                  <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                    <LazyLatencyDistributionChart
                      buckets={distribution.buckets}
                      successfulRequests={distribution.successful_requests}
                    />
                  </Suspense>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-heading">
                      Show data table
                    </summary>
                    <div className="mt-2 overflow-x-auto rounded-md border border-border">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-border bg-muted text-muted-foreground">
                          <tr>
                            <th scope="col" className="px-3 py-2">
                              Latency bucket
                            </th>
                            <th scope="col" className="px-3 py-2 text-right">
                              Successful requests
                            </th>
                            <th scope="col" className="px-3 py-2 text-right">
                              Share
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {distribution.buckets.map((bucket) => {
                            const label = formatLatencyBucketLabel(bucket);
                            const share =
                              distribution.successful_requests > 0
                                ? bucket.count / distribution.successful_requests
                                : 0;
                            return (
                              <tr key={label}>
                                <td className="px-3 py-2 whitespace-nowrap">{label}</td>
                                <td className="px-3 py-2 text-right tabular-nums">
                                  {formatInteger(bucket.count)}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">
                                  {formatPercent(share, 1)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </div>
              )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Latency percentiles over time</CardTitle>
            <CardDescription>
              p50, p95, and p99 duration for successful requests by UTC bucket
            </CardDescription>
          </CardHeader>
          <CardContent>
            {timeseriesQuery.isPending && (
              <div aria-busy="true" data-testid="latency-timeseries-skeleton">
                <Skeleton className="h-64 w-full" />
              </div>
            )}
            {!timeseriesQuery.isPending && Boolean(timeseriesQuery.error) && (
              <ErrorState
                message={getSafeDashboardErrorMessage(timeseriesQuery.error)}
                onRetry={() => void timeseriesQuery.refetch()}
              />
            )}
            {isLatencyTimeseriesEmpty && (
              <EmptyState
                headingAs="h3"
                title="No latency points in this range"
                description="Successful requests are required to compute percentile series."
              />
            )}
            {!timeseriesQuery.isPending &&
              !timeseriesQuery.error &&
              !isLatencyTimeseriesEmpty &&
              timeseriesQuery.data && (
                <div>
                  <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                    <LazyLatencyTimeseriesChart
                      points={timeseriesQuery.data.points}
                      interval={timeseriesQuery.data.interval}
                      overallP95Ms={current?.p95_latency_ms ?? null}
                    />
                  </Suspense>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-heading">
                      Show data table
                    </summary>
                    <div className="mt-2 overflow-x-auto rounded-md border border-border">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-border bg-muted text-muted-foreground">
                          <tr>
                            <th scope="col" className="px-3 py-2">
                              Time (UTC)
                            </th>
                            <th scope="col" className="px-3 py-2 text-right">
                              p50
                            </th>
                            <th scope="col" className="px-3 py-2 text-right">
                              p95
                            </th>
                            <th scope="col" className="px-3 py-2 text-right">
                              p99
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {timeseriesQuery.data.points.map((pt) => (
                            <tr key={pt.bucket_start}>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {formatUtcDateTime(pt.bucket_start)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatMs(pt.p50_latency_ms)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatMs(pt.p95_latency_ms)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatMs(pt.p99_latency_ms)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </div>
              )}
          </CardContent>
        </Card>
      </section>

      <section aria-label="Error analysis" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Errors over time</CardTitle>
              <CardDescription>Failed requests per UTC bucket</CardDescription>
            </div>
            {current && (
              <Badge variant={current.errors > 0 ? "danger" : "neutral"}>
                {formatInteger(current.errors)} errors ({formatPercent(current.error_rate, 2)})
              </Badge>
            )}
          </CardHeader>
          <CardContent>
            {timeseriesQuery.isPending && (
              <div aria-busy="true" data-testid="errors-timeseries-skeleton">
                <Skeleton className="h-64 w-full" />
              </div>
            )}
            {!timeseriesQuery.isPending && Boolean(timeseriesQuery.error) && (
              <ErrorState
                message={getSafeDashboardErrorMessage(timeseriesQuery.error)}
                onRetry={() => void timeseriesQuery.refetch()}
              />
            )}
            {isErrorsTimeseriesEmpty && (
              <EmptyState
                headingAs="h3"
                title="No failed requests in this range"
                description="All recorded telemetry events succeeded during the selected window."
              />
            )}
            {!timeseriesQuery.isPending &&
              !timeseriesQuery.error &&
              !isErrorsTimeseriesEmpty &&
              timeseriesQuery.data && (
                <div>
                  <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                    <LazyErrorsTimeseriesChart
                      points={timeseriesQuery.data.points}
                      interval={timeseriesQuery.data.interval}
                    />
                  </Suspense>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-heading">
                      Show data table
                    </summary>
                    <div className="mt-2 overflow-x-auto rounded-md border border-border">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-border bg-muted text-muted-foreground">
                          <tr>
                            <th scope="col" className="px-3 py-2">
                              Time (UTC)
                            </th>
                            <th scope="col" className="px-3 py-2 text-right">
                              Errors
                            </th>
                            <th scope="col" className="px-3 py-2 text-right">
                              Total
                            </th>
                            <th scope="col" className="px-3 py-2 text-right">
                              Error rate
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {timeseriesQuery.data.points.map((pt) => (
                            <tr key={pt.bucket_start}>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {formatUtcDateTime(pt.bucket_start)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatInteger(pt.errors)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatInteger(pt.requests)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatPercent(pt.error_rate, 2)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </div>
              )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Error types (recent failed requests)</CardTitle>
            <CardDescription>
              Grouped across the latest up to 100 failed events workspace-wide (times in UTC)
            </CardDescription>
          </CardHeader>
          <CardContent>
            {recentErrorsQuery.isPending && (
              <div className="space-y-3" aria-busy="true" data-testid="error-types-skeleton">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            )}
            {!recentErrorsQuery.isPending && Boolean(recentErrorsQuery.error) && (
              <ErrorState
                message={getSafeDashboardErrorMessage(recentErrorsQuery.error)}
                onRetry={() => void recentErrorsQuery.refetch()}
              />
            )}
            {!recentErrorsQuery.isPending &&
              !recentErrorsQuery.error &&
              errorTypeRows.length === 0 && (
                <EmptyState
                  headingAs="h3"
                  title="No failed requests recorded"
                  description="Error types will appear here if any failed telemetry events occur."
                />
              )}
            {!recentErrorsQuery.isPending &&
              !recentErrorsQuery.error &&
              errorTypeRows.length > 0 && (
                <SimpleTable
                  caption="Error types from recent failed requests"
                  columns={errorTypeColumns}
                  rows={errorTypeRows}
                  rowKey={(row) => row.errorType}
                />
              )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
