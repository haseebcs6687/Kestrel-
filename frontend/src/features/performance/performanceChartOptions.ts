import { DEFAULT_CHART_COLORS, type ChartThemeColors } from "@/components/charts/useChartTheme";
import {
  shouldIncludeDateOnHourlyAxis,
  type AxisTooltipParam,
} from "@/features/dashboard/chartOptions";
import {
  formatCompactNumber,
  formatInteger,
  formatPercent,
  formatUtcBucketLabel,
  formatUtcDateTime,
} from "@/lib/format";
import type {
  LatencyBucket,
  TimeseriesInterval,
  TimeseriesPoint,
  UsageEventRead,
} from "@/lib/types";

export interface ErrorTypeSummaryRow {
  errorType: string;
  count: number;
  share: number;
  providers: string;
  latestOccurredAt: string;
}

export function formatLatencyBucketLabel(bucket: LatencyBucket): string {
  if (bucket.upper_ms === null) {
    return `${formatInteger(bucket.lower_ms)}+ ms`;
  }
  return `${formatInteger(bucket.lower_ms)}–${formatInteger(bucket.upper_ms)} ms`;
}

export function buildLatencyDistributionAriaLabel(
  buckets: LatencyBucket[],
  successfulRequests: number,
): string {
  return `Latency distribution over ${formatInteger(successfulRequests)} successful requests across ${formatInteger(buckets.length)} buckets`;
}

/**
 * Pure option builder for the fixed-edge latency distribution histogram (successful requests).
 * Uses only bucket boundaries and counts with renderMode "richText".
 */
export function buildLatencyDistributionOption(
  buckets: LatencyBucket[],
  successfulRequests: number,
  colors: ChartThemeColors = DEFAULT_CHART_COLORS,
) {
  const categories = buckets.map(formatLatencyBucketLabel);
  const data = buckets.map((b) => b.count);

  return {
    animation: false,
    color: [colors.primary],
    tooltip: {
      trigger: "axis" as const,
      renderMode: "richText" as const,
      axisPointer: { type: "shadow" as const },
      backgroundColor: colors.card,
      borderColor: colors.border,
      textStyle: { color: colors.text, fontSize: 12 },
      formatter: (rawParams: unknown) => {
        const list = Array.isArray(rawParams) ? (rawParams as AxisTooltipParam[]) : [];
        const firstIdx = list[0]?.dataIndex;
        const bucket = typeof firstIdx === "number" ? buckets[firstIdx] : undefined;
        if (!bucket) return "";
        const share = successfulRequests > 0 ? bucket.count / successfulRequests : 0;
        return [
          formatLatencyBucketLabel(bucket),
          `Successful requests: ${formatInteger(bucket.count)}`,
          `Share: ${formatPercent(share, 1)}`,
        ].join("\n");
      },
    },
    grid: {
      top: 24,
      right: 24,
      bottom: 44,
      left: 56,
    },
    xAxis: {
      type: "category" as const,
      name: "ms",
      nameLocation: "end" as const,
      nameGap: 10,
      nameTextStyle: { color: colors.mutedText, fontSize: 11 },
      data: categories,
      axisLine: { lineStyle: { color: colors.grid } },
      axisLabel: { color: colors.mutedText, fontSize: 11, rotate: 20 },
    },
    yAxis: {
      type: "value" as const,
      name: "Requests",
      minInterval: 1,
      nameTextStyle: { color: colors.mutedText, fontSize: 11 },
      axisLabel: {
        color: colors.mutedText,
        fontSize: 11,
        formatter: (value: number) => formatCompactNumber(value),
      },
      splitLine: { lineStyle: { color: colors.grid } },
    },
    series: [
      {
        name: "Successful requests",
        type: "bar" as const,
        barMaxWidth: 36,
        data,
        itemStyle: { color: colors.primary },
      },
    ],
  };
}

export function buildErrorsChartAriaLabel(
  points: TimeseriesPoint[],
  interval: TimeseriesInterval,
): string {
  const unitLabel = interval === "hour" ? "per hour" : "per day";
  const spanLabel = interval === "hour" ? `${points.length} hours` : `${points.length} days`;
  let totalErrors = 0;
  for (const pt of points) {
    totalErrors += pt.errors;
  }
  return `Failed requests ${unitLabel}, ${spanLabel}, ${formatInteger(totalErrors)} total errors`;
}

/**
 * Pure option builder for the "Errors over time" bar chart.
 * Semantic danger red is reserved exclusively for error bars, with partial opacity 0.45.
 */
export function buildErrorsChartOption(
  points: TimeseriesPoint[],
  interval: TimeseriesInterval,
  colors: ChartThemeColors = DEFAULT_CHART_COLORS,
) {
  const includeDate = interval === "hour" && shouldIncludeDateOnHourlyAxis(points);
  const categories = points.map((p) => formatUtcBucketLabel(p.bucket_start, interval, includeDate));
  const data = points.map((p) => ({
    value: p.errors,
    itemStyle: {
      color: colors.danger,
      opacity: p.partial ? 0.45 : 1,
    },
  }));

  return {
    animation: false,
    color: [colors.danger],
    tooltip: {
      trigger: "axis" as const,
      renderMode: "richText" as const,
      axisPointer: { type: "shadow" as const },
      backgroundColor: colors.card,
      borderColor: colors.border,
      textStyle: { color: colors.text, fontSize: 12 },
      formatter: (rawParams: unknown) => {
        const list = Array.isArray(rawParams) ? (rawParams as AxisTooltipParam[]) : [];
        const firstIdx = list[0]?.dataIndex;
        const point = typeof firstIdx === "number" ? points[firstIdx] : undefined;
        if (!point) return "";
        const header = formatUtcDateTime(point.bucket_start);
        return [
          point.partial ? `${header} (partial)` : header,
          `Errors: ${formatInteger(point.errors)}`,
          `Total requests: ${formatInteger(point.requests)}`,
          `Error rate: ${formatPercent(point.error_rate, 2)}`,
        ].join("\n");
      },
    },
    legend: {
      show: true,
      top: 0,
      right: 16,
      textStyle: { color: colors.mutedText, fontSize: 12 },
    },
    grid: {
      top: 36,
      right: 44,
      bottom: 28,
      left: 56,
    },
    xAxis: {
      type: "category" as const,
      name: "UTC",
      nameLocation: "end" as const,
      nameGap: 10,
      nameTextStyle: { color: colors.mutedText, fontSize: 11 },
      data: categories,
      axisLine: { lineStyle: { color: colors.grid } },
      axisLabel: { color: colors.mutedText, fontSize: 11 },
    },
    yAxis: {
      type: "value" as const,
      name: "Errors",
      minInterval: 1,
      nameTextStyle: { color: colors.mutedText, fontSize: 11 },
      axisLabel: {
        color: colors.mutedText,
        fontSize: 11,
        formatter: (value: number) => formatCompactNumber(value),
      },
      splitLine: { lineStyle: { color: colors.grid } },
    },
    series: [
      {
        name: "Errors",
        type: "bar" as const,
        barMaxWidth: 28,
        data,
      },
    ],
  };
}

/** Aggregate recent failed usage events by `error_type`, sorted descending by count. */
export function aggregateErrorTypes(events: UsageEventRead[]): ErrorTypeSummaryRow[] {
  const failed = events.filter((e) => e.status === "error");
  if (failed.length === 0) return [];

  const buckets = new Map<
    string,
    { count: number; providers: Set<string>; latestOccurredAt: string }
  >();

  for (const event of failed) {
    const key = event.error_type?.trim() || "Unspecified";
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        count: 1,
        providers: new Set([event.provider]),
        latestOccurredAt: event.occurred_at,
      });
    } else {
      existing.count += 1;
      existing.providers.add(event.provider);
      if (Date.parse(event.occurred_at) > Date.parse(existing.latestOccurredAt)) {
        existing.latestOccurredAt = event.occurred_at;
      }
    }
  }

  return Array.from(buckets.entries())
    .map(([errorType, entry]) => ({
      errorType,
      count: entry.count,
      share: entry.count / failed.length,
      providers: Array.from(entry.providers).sort().join(", "),
      latestOccurredAt: entry.latestOccurredAt,
    }))
    .sort((a, b) => b.count - a.count || a.errorType.localeCompare(b.errorType));
}
