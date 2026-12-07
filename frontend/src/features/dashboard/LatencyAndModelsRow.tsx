import { Suspense, lazy } from "react";
import { DeltaBadge } from "@/components/common/DeltaBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { SimpleTable, type TableColumn } from "@/components/common/SimpleTable";
import { Skeleton } from "@/components/common/Skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import {
  deltaFor,
  formatCompactNumber,
  formatInteger,
  formatMs,
  formatUsd,
  formatUtcDateTime,
} from "@/lib/format";
import type {
  BreakdownItem,
  BreakdownResponse,
  SummaryResponse,
  TimeseriesResponse,
} from "@/lib/types";

const LazyLatencyTimeseriesChart = lazy(() =>
  import("@/features/dashboard/LatencyTimeseriesChart").then((m) => ({
    default: m.LatencyTimeseriesChart,
  })),
);

interface LatencyAndModelsRowProps {
  summary: SummaryResponse | undefined;
  timeseries: TimeseriesResponse | undefined;
  timeseriesPending: boolean;
  timeseriesError: unknown;
  onRetryTimeseries: () => void;
  models: BreakdownResponse | undefined;
  modelsPending: boolean;
  modelsError: unknown;
  onRetryModels: () => void;
}

const topModelsColumns: Array<TableColumn<BreakdownItem>> = [
  {
    key: "model",
    header: "Model",
    cell: (row) => (
      <div className="min-w-0">
        <div className="font-medium text-heading break-words [overflow-wrap:anywhere]">
          {row.model ?? "—"}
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
    key: "tokens",
    header: "Tokens",
    align: "right",
    cell: (row) => (
      <span className="whitespace-nowrap">{formatCompactNumber(row.total_tokens)}</span>
    ),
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
  {
    key: "p95",
    header: "p95",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap">{formatMs(row.p95_latency_ms)}</span>,
  },
];

export function LatencyAndModelsRow({
  summary,
  timeseries,
  timeseriesPending,
  timeseriesError,
  onRetryTimeseries,
  models,
  modelsPending,
  modelsError,
  onRetryModels,
}: LatencyAndModelsRowProps) {
  const points = timeseries?.points ?? [];
  const totalRequests = points.reduce((acc, p) => acc + p.requests, 0);
  const hasAnyLatencyPoint = points.some(
    (p) => p.p50_latency_ms !== null || p.p95_latency_ms !== null || p.p99_latency_ms !== null,
  );
  const isLatencyEmpty =
    !timeseriesPending && !timeseriesError && (totalRequests === 0 || !hasAnyLatencyPoint);

  const p95Overall = summary?.current.p95_latency_ms ?? null;
  const p95Previous = summary?.previous.p95_latency_ms ?? null;
  const p95Delta = deltaFor("latency", p95Overall, p95Previous);

  const modelItems = (models?.items ?? []).slice(0, 5);
  const isModelsEmpty = !modelsPending && !modelsError && modelItems.length === 0;

  return (
    <section aria-label="Latency and top models" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Latency (successful requests)</CardTitle>
              <CardDescription>p50, p95, and p99 response duration in milliseconds</CardDescription>
            </div>
            {!isLatencyEmpty && summary && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-heading tabular-nums">
                  p95 {formatMs(p95Overall)}
                </span>
                {p95Delta.kind === "value" || p95Delta.kind === "new" ? (
                  <DeltaBadge
                    value={p95Delta.value}
                    direction={p95Delta.direction}
                    polarity={p95Delta.polarity}
                  />
                ) : null}
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {timeseriesPending && (
            <div aria-busy="true" data-testid="latency-chart-skeleton">
              <Skeleton className="h-64 w-full" />
            </div>
          )}
          {!timeseriesPending && Boolean(timeseriesError) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(timeseriesError)}
              onRetry={onRetryTimeseries}
            />
          )}
          {isLatencyEmpty && (
            <EmptyState
              headingAs="h3"
              title="No events in this range."
              description="Try 7d or 30d."
            />
          )}
          {!timeseriesPending && !timeseriesError && !isLatencyEmpty && timeseries && (
            <div>
              <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                <LazyLatencyTimeseriesChart
                  points={timeseries.points}
                  interval={timeseries.interval}
                  overallP95Ms={p95Overall}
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
                        <th scope="col" className="px-3 py-2">
                          Bucket
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {timeseries.points.map((pt) => (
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

      <Card>
        <CardHeader>
          <CardTitle>Top models</CardTitle>
          <CardDescription>Top 5 models by request count</CardDescription>
        </CardHeader>
        <CardContent>
          {modelsPending && (
            <div className="space-y-3" aria-busy="true" data-testid="top-models-skeleton">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          )}
          {!modelsPending && Boolean(modelsError) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(modelsError)}
              onRetry={onRetryModels}
            />
          )}
          {isModelsEmpty && (
            <EmptyState
              headingAs="h3"
              title="No events in this range."
              description="Try 7d or 30d."
            />
          )}
          {!modelsPending && !modelsError && !isModelsEmpty && (
            <SimpleTable
              caption="Top 5 models"
              columns={topModelsColumns}
              rows={modelItems}
              rowKey={(row) => `${row.provider ?? "unknown"}::${row.model ?? "unknown"}`}
            />
          )}
        </CardContent>
      </Card>
    </section>
  );
}
