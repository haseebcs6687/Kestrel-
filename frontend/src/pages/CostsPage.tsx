import { Suspense, lazy, useState } from "react";
import { DollarSign } from "lucide-react";
import { Link } from "react-router";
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
import { formatBreakdownLabel } from "@/features/costs/costChartOptions";
import { selectSparklinePoints } from "@/features/dashboard/KpiRow";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { isDemoWorkspace } from "@/lib/analytics/range";
import { useUrlRange } from "@/lib/analytics/useUrlRange";
import {
  useAnalyticsBreakdown,
  useAnalyticsSummary,
  useAnalyticsTimeseries,
  useCostAnomalies,
} from "@/lib/api/analytics";
import {
  deltaFor,
  formatCompactNumber,
  formatInteger,
  formatPercent,
  formatUsd,
  formatUtcDateTime,
  formatUtcShortTime,
  usdStringToChartValue,
} from "@/lib/format";
import type { BreakdownBy, BreakdownItem, CostAnomalyItem } from "@/lib/types";

const LazyCostTimeseriesChart = lazy(() =>
  import("@/features/costs/CostTimeseriesChart").then((m) => ({
    default: m.CostTimeseriesChart,
  })),
);

const LazyCostBreakdownChart = lazy(() =>
  import("@/features/costs/CostBreakdownChart").then((m) => ({
    default: m.CostBreakdownChart,
  })),
);

const providerColumns: Array<TableColumn<BreakdownItem>> = [
  {
    key: "provider",
    header: "Provider",
    cell: (row) => (
      <span className="font-medium text-heading break-words [overflow-wrap:anywhere]">
        {row.provider ?? "Unknown"}
      </span>
    ),
  },
  {
    key: "requests",
    header: "Requests",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatInteger(row.requests)}</span>,
  },
  {
    key: "priced",
    header: "Priced",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatInteger(row.priced_requests)}</span>,
  },
  {
    key: "cost",
    header: "Est. cost",
    align: "right",
    cell: (row) => (
      <span className="whitespace-nowrap">
        {row.priced_requests === 0 ? "—" : formatUsd(row.estimated_cost_usd)}
      </span>
    ),
  },
];

const modelColumns: Array<TableColumn<BreakdownItem>> = [
  {
    key: "model",
    header: "Model",
    cell: (row) => (
      <div className="min-w-0">
        <div className="font-medium text-heading break-words [overflow-wrap:anywhere]">
          {row.model ?? "Unknown"}
        </div>
        <div className="text-xs text-muted-foreground break-words [overflow-wrap:anywhere]">
          {row.provider ?? "—"}
        </div>
      </div>
    ),
  },
  {
    key: "requests",
    header: "Requests",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatInteger(row.requests)}</span>,
  },
  {
    key: "priced",
    header: "Priced",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatInteger(row.priced_requests)}</span>,
  },
  {
    key: "cost",
    header: "Est. cost",
    align: "right",
    cell: (row) => (
      <span className="whitespace-nowrap">
        {row.priced_requests === 0 ? "—" : formatUsd(row.estimated_cost_usd)}
      </span>
    ),
  },
];

const anomalyColumns: Array<TableColumn<CostAnomalyItem>> = [
  {
    key: "day",
    header: "UTC Day",
    cell: (row) => <span className="whitespace-nowrap">{row.day}</span>,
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
    key: "cost_usd",
    header: "Day spend",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatUsd(row.cost_usd)}</span>,
  },
  {
    key: "baseline_usd",
    header: "Baseline median",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatUsd(row.baseline_usd)}</span>,
  },
  {
    key: "ratio",
    header: "Ratio",
    align: "right",
    cell: (row) => (
      <Badge variant="warning">
        {row.ratio === null ? "New (> $0)" : `${row.ratio.toFixed(1)}×`}
      </Badge>
    ),
  },
  {
    key: "requests",
    header: "Requests",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatInteger(row.requests)}</span>,
  },
];

interface BreakdownCardProps {
  title: string;
  description: string;
  by: BreakdownBy;
  items: BreakdownItem[];
  pending: boolean;
  error: unknown;
  onRetry: () => void;
  columns: Array<TableColumn<BreakdownItem>>;
}

function CostBreakdownCard({
  title,
  description,
  by,
  items,
  pending,
  error,
  onRetry,
  columns,
}: BreakdownCardProps) {
  const isEmpty = !pending && !error && items.length === 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {pending && (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        )}
        {!pending && Boolean(error) && (
          <ErrorState message={getSafeDashboardErrorMessage(error)} onRetry={onRetry} />
        )}
        {isEmpty && (
          <EmptyState
            headingAs="h3"
            title="No spend data in this range"
            description="Try 7d or 30d, or configure model prices on the Pricing page."
          />
        )}
        {!pending && !error && !isEmpty && (
          <>
            <Suspense fallback={<Skeleton className="h-64 w-full" />}>
              <LazyCostBreakdownChart items={items} by={by} />
            </Suspense>
            <details>
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-heading">
                Show data table
              </summary>
              <div className="mt-2 overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-border bg-muted text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2">
                        {by === "provider" ? "Provider" : "Model"}
                      </th>
                      <th scope="col" className="px-3 py-2 text-right">
                        Requests
                      </th>
                      <th scope="col" className="px-3 py-2 text-right">
                        Est. cost
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {items.map((item) => {
                      const label = formatBreakdownLabel(item, by);
                      return (
                        <tr key={label}>
                          <td className="px-3 py-2">{label}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatInteger(item.requests)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {item.priced_requests === 0 ? "—" : formatUsd(item.estimated_cost_usd)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </details>
            <SimpleTable
              caption={title}
              columns={columns}
              rows={items}
              rowKey={(item) => formatBreakdownLabel(item, by)}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function CostsPage() {
  useDocumentTitle("Costs · Kestrel");
  const auth = useOptionalAuth();
  const [range, setRange] = useUrlRange();
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const showDemoBanner = isDemoWorkspace(auth?.workspace?.slug);

  const summaryQuery = useAnalyticsSummary(range, true);
  const timeseriesQuery = useAnalyticsTimeseries(range, true);
  const providersQuery = useAnalyticsBreakdown(range, "provider", "cost", 10, true);
  const modelsQuery = useAnalyticsBreakdown(range, "model", "cost", 10, true);
  const anomaliesQuery = useCostAnomalies(range, true);

  const isAnyFetching =
    manualRefreshing ||
    summaryQuery.isFetching ||
    timeseriesQuery.isFetching ||
    providersQuery.isFetching ||
    modelsQuery.isFetching ||
    anomaliesQuery.isFetching;

  const latestUpdatedAt = Math.max(
    summaryQuery.dataUpdatedAt,
    timeseriesQuery.dataUpdatedAt,
    providersQuery.dataUpdatedAt,
    modelsQuery.dataUpdatedAt,
    anomaliesQuery.dataUpdatedAt,
  );

  async function handleRefresh() {
    setManualRefreshing(true);
    try {
      await Promise.all([
        summaryQuery.refetch(),
        timeseriesQuery.refetch(),
        providersQuery.refetch(),
        modelsQuery.refetch(),
        anomaliesQuery.refetch(),
      ]);
      setLiveAnnouncement(`Updated at ${formatUtcShortTime(new Date())}`);
    } finally {
      setManualRefreshing(false);
    }
  }

  const current = summaryQuery.data?.current;
  const previous = summaryQuery.data?.previous;
  const isPartialCoverage = Boolean(current && current.unpriced_requests > 0);
  const pricedPct =
    current && current.cost_coverage !== null ? Math.round(current.cost_coverage * 100) : null;

  const sparklinePoints = selectSparklinePoints(timeseriesQuery.data?.points ?? []);
  const costSparklineValues = sparklinePoints.map((pt) =>
    usdStringToChartValue(pt.estimated_cost_usd),
  );

  const costDelta =
    current && previous
      ? deltaFor(
          "cost",
          usdStringToChartValue(current.estimated_cost_usd),
          usdStringToChartValue(previous.estimated_cost_usd),
          {
            current: current.cost_coverage,
            previous: previous.cost_coverage,
            previousRequests: previous.requests,
          },
        )
      : { kind: "none" as const };

  const timeseriesPoints = timeseriesQuery.data?.points ?? [];
  const totalCostInSeries = timeseriesPoints.reduce((acc, p) => acc + p.priced_requests, 0);
  const isTimeseriesEmpty =
    !timeseriesQuery.isPending && !timeseriesQuery.error && totalCostInSeries === 0;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Costs"
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Costs" }]}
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

      {current && current.requests > 0 && (
        <div
          role="status"
          className={
            isPartialCoverage
              ? "flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-warning-bg px-4 py-2.5 text-sm text-warning-fg"
              : "flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-4 py-2.5 text-sm text-muted-foreground"
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            {isPartialCoverage && <Badge variant="warning">Partial</Badge>}
            <span>
              {current.priced_requests === 0
                ? `No priced events in this range (${formatInteger(current.unpriced_requests)} unpriced).`
                : `Priced: ${pricedPct ?? 0}% of requests (${formatInteger(current.unpriced_requests)} unpriced) · Estimated at list price`}
            </span>
          </div>
          <Link
            to="/pricing"
            className="text-xs font-medium text-primary underline underline-offset-2 hover:opacity-80"
          >
            Configure model prices
          </Link>
        </div>
      )}

      <section
        aria-label="Cost metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {summaryQuery.isPending ? (
          <>
            <StatCard label="Estimated cost" value="—" loading />
            <StatCard label="Priced requests" value="—" loading />
            <StatCard label="Cost coverage" value="—" loading />
            <StatCard label="Cost anomalies" value="—" loading />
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
              label="Estimated cost"
              value={
                !current || current.priced_requests === 0
                  ? "—"
                  : formatUsd(current.estimated_cost_usd)
              }
              valueTitle={current?.estimated_cost_usd}
              delta={
                costDelta.kind === "value" || costDelta.kind === "new"
                  ? {
                      value: costDelta.value,
                      direction: costDelta.direction,
                      polarity: costDelta.polarity,
                    }
                  : undefined
              }
              deltaExtra={
                costDelta.kind === "not_comparable" ? (
                  <Badge variant="neutral" title={costDelta.reason}>
                    {costDelta.label}
                  </Badge>
                ) : undefined
              }
              subText={
                current && current.requests > 0 ? (
                  <span className="inline-flex flex-wrap items-center gap-1">
                    <span>Priced: {pricedPct ?? 0}% of requests</span>
                    {isPartialCoverage && <Badge variant="warning">Partial</Badge>}
                  </span>
                ) : (
                  "No requests in range"
                )
              }
              footnote="Estimated at list price"
              sparkline={
                costSparklineValues.length > 0
                  ? {
                      data: costSparklineValues,
                      ariaLabel: "Estimated cost trend across complete buckets",
                    }
                  : undefined
              }
            />

            <StatCard
              label="Priced requests"
              value={current ? formatCompactNumber(current.priced_requests) : "0"}
              valueTitle={current ? formatInteger(current.priced_requests) : "0"}
              subText={
                current
                  ? `${formatInteger(current.unpriced_requests)} unpriced requests`
                  : undefined
              }
            />

            <StatCard
              label="Cost coverage"
              value={
                current && current.cost_coverage !== null
                  ? formatPercent(current.cost_coverage, 1)
                  : "—"
              }
              subText={
                current ? `of ${formatCompactNumber(current.requests)} total requests` : undefined
              }
            />

            <StatCard
              label="Flagged anomalies"
              value={
                anomaliesQuery.data ? formatInteger(anomaliesQuery.data.anomalies.length) : "—"
              }
              badge={
                anomaliesQuery.data && anomaliesQuery.data.anomalies.length > 0 ? (
                  <Badge variant="warning">Spike</Badge>
                ) : undefined
              }
              subText={
                anomaliesQuery.data
                  ? `${anomaliesQuery.data.parameters.factor}× trailing ${anomaliesQuery.data.parameters.baseline_days}-day median`
                  : "Evaluating spend baseline"
              }
            />
          </>
        )}
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Estimated cost over time</CardTitle>
          <CardDescription>
            List-price USD spend by UTC bucket (partial edge buckets dimmed)
          </CardDescription>
        </CardHeader>
        <CardContent>
          {timeseriesQuery.isPending && (
            <div aria-busy="true" data-testid="cost-timeseries-skeleton">
              <Skeleton className="h-64 w-full" />
            </div>
          )}
          {!timeseriesQuery.isPending && Boolean(timeseriesQuery.error) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(timeseriesQuery.error)}
              onRetry={() => void timeseriesQuery.refetch()}
            />
          )}
          {isTimeseriesEmpty && (
            <EmptyState
              icon={DollarSign}
              headingAs="h3"
              title="No priced spend in this range"
              description="Configure model pricing or widen the selected date range."
            />
          )}
          {!timeseriesQuery.isPending &&
            !timeseriesQuery.error &&
            !isTimeseriesEmpty &&
            timeseriesQuery.data && (
              <div>
                <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                  <LazyCostTimeseriesChart
                    points={timeseriesQuery.data.points}
                    interval={timeseriesQuery.data.interval}
                    totalCostUsd={current?.estimated_cost_usd ?? "0.00000000"}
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
                            Est. cost
                          </th>
                          <th scope="col" className="px-3 py-2 text-right">
                            Priced requests
                          </th>
                          <th scope="col" className="px-3 py-2">
                            Bucket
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
                              {formatUsd(pt.estimated_cost_usd)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {formatInteger(pt.priced_requests)}
                            </td>
                            <td className="px-3 py-2">{pt.partial ? "Partial" : "Complete"}</td>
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

      <section
        aria-label="Cost breakdown by provider and model"
        className="grid grid-cols-1 gap-4 lg:grid-cols-2"
      >
        <CostBreakdownCard
          title="Cost by provider"
          description="Top 10 providers ranked by estimated list-price spend"
          by="provider"
          items={providersQuery.data?.items ?? []}
          pending={providersQuery.isPending}
          error={providersQuery.error}
          onRetry={() => void providersQuery.refetch()}
          columns={providerColumns}
        />

        <CostBreakdownCard
          title="Cost by model"
          description="Top 10 models ranked by estimated list-price spend"
          by="model"
          items={modelsQuery.data?.items ?? []}
          pending={modelsQuery.isPending}
          error={modelsQuery.error}
          onRetry={() => void modelsQuery.refetch()}
          columns={modelColumns}
        />
      </section>

      <section aria-label="Cost anomalies">
        <Card>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Cost anomalies</CardTitle>
              <CardDescription>
                {anomaliesQuery.data
                  ? `${anomaliesQuery.data.note} · Threshold ${anomaliesQuery.data.parameters.factor}× trailing ${anomaliesQuery.data.parameters.baseline_days}-day median (min ${formatUsd(anomaliesQuery.data.parameters.min_cost_usd)})`
                  : "Daily per-application spend spikes above trailing median baseline"}
              </CardDescription>
            </div>
            {anomaliesQuery.data && anomaliesQuery.data.unpriced_requests > 0 && (
              <Badge variant="warning">
                {formatInteger(anomaliesQuery.data.unpriced_requests)} unpriced excluded
              </Badge>
            )}
          </CardHeader>
          <CardContent>
            {anomaliesQuery.isPending && (
              <div className="space-y-3" aria-busy="true" data-testid="cost-anomalies-skeleton">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            )}
            {!anomaliesQuery.isPending && Boolean(anomaliesQuery.error) && (
              <ErrorState
                message={getSafeDashboardErrorMessage(anomaliesQuery.error)}
                onRetry={() => void anomaliesQuery.refetch()}
              />
            )}
            {!anomaliesQuery.isPending &&
              !anomaliesQuery.error &&
              (anomaliesQuery.data?.anomalies.length ?? 0) === 0 && (
                <EmptyState
                  headingAs="h3"
                  title="No cost anomalies detected"
                  description="Daily per-application spend stayed below the anomaly spike threshold in this range."
                />
              )}
            {!anomaliesQuery.isPending &&
              !anomaliesQuery.error &&
              anomaliesQuery.data &&
              anomaliesQuery.data.anomalies.length > 0 && (
                <SimpleTable
                  caption="Cost anomalies"
                  columns={anomalyColumns}
                  rows={anomaliesQuery.data.anomalies}
                  rowKey={(row) => `${row.day}:${row.app_name}`}
                />
              )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
