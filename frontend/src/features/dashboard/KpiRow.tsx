import { DeltaBadge } from "@/components/common/DeltaBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { StatCard } from "@/components/common/StatCard";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import {
  deltaFor,
  formatCompactNumber,
  formatInteger,
  formatPercent,
  formatUsd,
  type DeltaDescriptor,
} from "@/lib/format";
import type { SummaryResponse, TimeseriesPoint, TimeseriesResponse } from "@/lib/types";

export function selectSparklinePoints(points: TimeseriesPoint[]): TimeseriesPoint[] {
  return points.filter((p) => !p.partial);
}

interface KpiRowProps {
  summary: SummaryResponse | undefined;
  summaryPending: boolean;
  summaryError: unknown;
  onRetrySummary: () => void;
  timeseries: TimeseriesResponse | undefined;
}

function renderDeltaElement(descriptor: DeltaDescriptor) {
  if (descriptor.kind === "none") {
    return null;
  }
  if (descriptor.kind === "not_comparable") {
    return (
      <Badge variant="neutral" title={descriptor.reason} data-testid="delta-not-comparable">
        {descriptor.label}
        <span className="sr-only"> ({descriptor.reason})</span>
      </Badge>
    );
  }
  return (
    <DeltaBadge
      value={descriptor.value}
      direction={descriptor.direction}
      polarity={descriptor.polarity}
    />
  );
}

export function KpiRow({
  summary,
  summaryPending,
  summaryError,
  onRetrySummary,
  timeseries,
}: KpiRowProps) {
  if (summaryPending) {
    return (
      <section
        aria-label="Key metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard label="Requests" value="—" loading />
        <StatCard label="Tokens" value="—" loading />
        <StatCard label="Estimated cost" value="—" loading />
        <StatCard label="Error rate" value="—" loading />
      </section>
    );
  }

  if (summaryError !== null && summaryError !== undefined) {
    return (
      <section aria-label="Key metrics">
        <Card>
          <CardContent className="pt-5">
            <ErrorState
              message={getSafeDashboardErrorMessage(summaryError)}
              onRetry={onRetrySummary}
            />
          </CardContent>
        </Card>
      </section>
    );
  }

  if (!summary || summary.current.requests === 0) {
    return (
      <section
        aria-label="Key metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {["Requests", "Tokens", "Estimated cost", "Error rate"].map((title) => (
          <Card key={title}>
            <CardContent className="pt-5">
              <p className="mb-2 text-xs font-medium text-muted-foreground">{title}</p>
              <EmptyState
                headingAs="h2"
                title="No events in this range."
                description="Try 7d or 30d."
              />
            </CardContent>
          </Card>
        ))}
      </section>
    );
  }

  const { current, previous } = summary;
  const points = timeseries?.points ?? [];
  const sparklinePoints = selectSparklinePoints(points);

  const measuredPct =
    current.total_tokens > 0
      ? Math.round((current.measured_total_tokens / current.total_tokens) * 100)
      : 0;
  const estimatedPct = current.total_tokens > 0 ? Math.max(0, 100 - measuredPct) : 0;

  const requestsDelta = deltaFor("requests", current.requests, previous.requests);
  const tokensDelta = deltaFor("tokens", current.total_tokens, previous.total_tokens);
  const errorDelta = deltaFor("error_rate", current.error_rate, previous.error_rate);

  // Display-only conversion for delta percent change; authoritative money totals remain strings.
  const costDelta = deltaFor(
    "cost",
    Number(current.estimated_cost_usd),
    Number(previous.estimated_cost_usd),
    {
      current: current.cost_coverage,
      previous: previous.cost_coverage,
      previousRequests: previous.requests,
    },
  );

  const isUnpricedOnly = current.priced_requests === 0;
  const isPartialCoverage =
    !isUnpricedOnly && current.cost_coverage !== null && current.cost_coverage < 1;
  const costValue = isUnpricedOnly ? "—" : formatUsd(current.estimated_cost_usd);

  return (
    <section
      aria-label="Key metrics"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <StatCard
        label="Requests"
        value={formatCompactNumber(current.requests)}
        valueTitle={formatInteger(current.requests)}
        deltaExtra={renderDeltaElement(requestsDelta)}
        sparkline={
          sparklinePoints.length > 0
            ? {
                data: sparklinePoints.map((p) => p.requests),
                ariaLabel: "Requests sparkline (UTC)",
                tone: "primary",
              }
            : undefined
        }
      />

      <StatCard
        label="Tokens"
        value={formatCompactNumber(current.total_tokens)}
        valueTitle={formatInteger(current.total_tokens)}
        subText={`measured ${measuredPct}% / estimated ${estimatedPct}%`}
        deltaExtra={renderDeltaElement(tokensDelta)}
        sparkline={
          sparklinePoints.length > 0
            ? {
                data: sparklinePoints.map((p) => p.total_tokens),
                ariaLabel: "Tokens sparkline (UTC)",
                tone: "primary",
              }
            : undefined
        }
      />

      <StatCard
        label="Estimated cost"
        value={costValue}
        deltaExtra={renderDeltaElement(costDelta)}
        subText={
          <div className="space-y-0.5">
            {isUnpricedOnly ? (
              <p>No prices configured</p>
            ) : (
              <p>
                Priced: {formatPercent(current.cost_coverage, 0)} of requests
                {isPartialCoverage ? " · Partial" : null}
              </p>
            )}
            {current.unpriced_requests > 0 && (
              <p>{formatInteger(current.unpriced_requests)} requests unpriced</p>
            )}
          </div>
        }
        footnote="Estimated at list price"
        sparkline={
          sparklinePoints.length > 0
            ? {
                data: sparklinePoints.map((p) => Number(p.estimated_cost_usd)),
                ariaLabel: "Estimated cost sparkline (UTC)",
                tone: "primary",
              }
            : undefined
        }
      />

      <StatCard
        label="Error rate"
        value={formatPercent(current.error_rate, 2)}
        subText={`${formatInteger(current.errors)} of ${formatInteger(current.requests)} requests failed`}
        deltaExtra={renderDeltaElement(errorDelta)}
        sparkline={
          sparklinePoints.length > 0
            ? {
                data: sparklinePoints.map((p) => Number((p.error_rate * 100).toFixed(2))),
                ariaLabel: "Error rate sparkline (UTC)",
                tone: "danger",
              }
            : undefined
        }
      />
    </section>
  );
}
