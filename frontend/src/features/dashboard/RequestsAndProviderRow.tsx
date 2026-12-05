import { Suspense, lazy } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { ProgressBarList } from "@/components/common/ProgressBarList";
import { Skeleton } from "@/components/common/Skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { formatInteger, formatPercent, formatUtcDateTime } from "@/lib/format";
import type { BreakdownResponse, TimeseriesResponse } from "@/lib/types";

const LazyRequestsTimeseriesChart = lazy(() =>
  import("@/features/dashboard/RequestsTimeseriesChart").then((m) => ({
    default: m.RequestsTimeseriesChart,
  })),
);

interface RequestsAndProviderRowProps {
  timeseries: TimeseriesResponse | undefined;
  timeseriesPending: boolean;
  timeseriesError: unknown;
  onRetryTimeseries: () => void;
  providers: BreakdownResponse | undefined;
  providersPending: boolean;
  providersError: unknown;
  onRetryProviders: () => void;
}

export function RequestsAndProviderRow({
  timeseries,
  timeseriesPending,
  timeseriesError,
  onRetryTimeseries,
  providers,
  providersPending,
  providersError,
  onRetryProviders,
}: RequestsAndProviderRowProps) {
  const points = timeseries?.points ?? [];
  const totalRequestsInSeries = points.reduce((acc, p) => acc + p.requests, 0);
  const isTimeseriesEmpty = !timeseriesPending && !timeseriesError && totalRequestsInSeries === 0;

  const providerItems = (providers?.items ?? []).slice(0, 5);
  const isProvidersEmpty = !providersPending && !providersError && providerItems.length === 0;

  return (
    <section
      aria-label="Requests and provider breakdown"
      className="grid grid-cols-1 gap-4 lg:grid-cols-3"
    >
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Requests over time</CardTitle>
          <CardDescription>Successful and failed requests by UTC bucket</CardDescription>
        </CardHeader>
        <CardContent>
          {timeseriesPending && (
            <div aria-busy="true" data-testid="requests-chart-skeleton">
              <Skeleton className="h-64 w-full" />
            </div>
          )}
          {!timeseriesPending && Boolean(timeseriesError) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(timeseriesError)}
              onRetry={onRetryTimeseries}
            />
          )}
          {isTimeseriesEmpty && (
            <EmptyState
              headingAs="h3"
              title="No events in this range."
              description="Try 7d or 30d."
            />
          )}
          {!timeseriesPending && !timeseriesError && !isTimeseriesEmpty && timeseries && (
            <div>
              <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                <LazyRequestsTimeseriesChart
                  points={timeseries.points}
                  interval={timeseries.interval}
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
                          Successful
                        </th>
                        <th scope="col" className="px-3 py-2 text-right">
                          Errors
                        </th>
                        <th scope="col" className="px-3 py-2 text-right">
                          Total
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
                            {formatInteger(Math.max(0, pt.requests - pt.errors))}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatInteger(pt.errors)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatInteger(pt.requests)}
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

      <Card className="lg:col-span-1">
        <CardHeader>
          <CardTitle>By provider</CardTitle>
          <CardDescription>Top 5 providers by request volume</CardDescription>
        </CardHeader>
        <CardContent>
          {providersPending && (
            <div className="space-y-4" aria-busy="true" data-testid="providers-card-skeleton">
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
            </div>
          )}
          {!providersPending && Boolean(providersError) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(providersError)}
              onRetry={onRetryProviders}
            />
          )}
          {isProvidersEmpty && (
            <EmptyState
              headingAs="h3"
              title="No events in this range."
              description="Try 7d or 30d."
            />
          )}
          {!providersPending && !providersError && !isProvidersEmpty && (
            <ProgressBarList
              items={providerItems.map((item, idx) => {
                const name = item.provider ?? "Unknown";
                return {
                  id: `${name}-${idx}`,
                  label: name,
                  formattedValue: `${formatPercent(item.share_of_requests, 1)} (${formatInteger(item.requests)})`,
                  percentage: item.share_of_requests * 100,
                  tone: "primary",
                };
              })}
            />
          )}
        </CardContent>
      </Card>
    </section>
  );
}
