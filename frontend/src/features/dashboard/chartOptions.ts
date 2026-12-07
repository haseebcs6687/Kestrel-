import { DEFAULT_CHART_COLORS, type ChartThemeColors } from "@/components/charts/useChartTheme";
import {
  formatCompactNumber,
  formatInteger,
  formatMs,
  formatUtcBucketLabel,
  formatUtcDateTime,
} from "@/lib/format";
import type { TimeseriesInterval, TimeseriesPoint } from "@/lib/types";

interface RequestsPointDatum {
  value: number;
  itemStyle: {
    color: string;
    opacity: number;
  };
}

export interface AxisTooltipParam {
  dataIndex?: number;
  seriesName?: string;
  value?: unknown;
}

/** Convert an rgb/rgba or 6-char RGB color string to rgba(..., alpha) without hex literals in source. */
export function withAlphaColor(color: string, alpha: number): string {
  const rgbMatch = color.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }
  const rgbaMatch = color.match(/^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*[\d.]+\s*\)$/i);
  if (rgbaMatch) {
    return `rgba(${rgbaMatch[1]}, ${rgbaMatch[2]}, ${rgbaMatch[3]}, ${alpha})`;
  }
  const trimmed = color.trim();
  if (trimmed.charCodeAt(0) === 35 && trimmed.length === 7) {
    const r = Number.parseInt(trimmed.slice(1, 3), 16);
    const g = Number.parseInt(trimmed.slice(3, 5), 16);
    const b = Number.parseInt(trimmed.slice(5, 7), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return color;
}

function getBucketHeaderText(point: TimeseriesPoint | undefined): string {
  if (!point) return "";
  const formatted = formatUtcDateTime(point.bucket_start);
  return point.partial ? `${formatted} (partial)` : formatted;
}

export function buildRequestsChartAriaLabel(
  points: TimeseriesPoint[],
  interval: TimeseriesInterval,
): string {
  const unitLabel = interval === "hour" ? "per hour" : "per day";
  const spanLabel = interval === "hour" ? `${points.length} hours` : `${points.length} days`;
  let total = 0;
  let errors = 0;
  for (const pt of points) {
    total += pt.requests;
    errors += pt.errors;
  }
  return `Requests ${unitLabel}, ${spanLabel}, ${formatInteger(total)} total, ${formatInteger(errors)} errors`;
}

export function buildLatencyChartAriaLabel(
  points: TimeseriesPoint[],
  interval: TimeseriesInterval,
  overallP95Ms: number | null,
): string {
  const unitLabel = interval === "hour" ? "per hour" : "per day";
  const spanLabel = interval === "hour" ? `${points.length} hours` : `${points.length} days`;
  return `Latency ${unitLabel} over successful requests, ${spanLabel}, p95 ${formatMs(overallP95Ms)}`;
}

export function shouldIncludeDateOnHourlyAxis(points: TimeseriesPoint[]): boolean {
  if (points.length < 2) return false;
  const firstMs = Date.parse(points[0]!.bucket_start);
  const lastMs = Date.parse(points[points.length - 1]!.bucket_start);
  if (!Number.isFinite(firstMs) || !Number.isFinite(lastMs)) {
    return points.length > 48;
  }
  return lastMs - firstMs > 48 * 3_600_000;
}

/**
 * Pure option builder for the stacked "Requests over time" ECharts bar chart.
 * Only timestamps, counts, and static series names are used (no API-supplied strings).
 */
export function buildRequestsChartOption(
  points: TimeseriesPoint[],
  interval: TimeseriesInterval,
  colors: ChartThemeColors = DEFAULT_CHART_COLORS,
) {
  const includeDate = interval === "hour" && shouldIncludeDateOnHourlyAxis(points);
  const categories = points.map((p) => formatUtcBucketLabel(p.bucket_start, interval, includeDate));

  const successfulData: RequestsPointDatum[] = points.map((p) => ({
    value: Math.max(0, p.requests - p.errors),
    itemStyle: {
      color: colors.primary,
      opacity: p.partial ? 0.45 : 1,
    },
  }));

  const errorData: RequestsPointDatum[] = points.map((p) => ({
    value: p.errors,
    itemStyle: {
      color: colors.danger,
      opacity: p.partial ? 0.45 : 1,
    },
  }));

  return {
    animation: false,
    color: [colors.primary, colors.danger],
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
        const okCount = Math.max(0, point.requests - point.errors);
        return [
          getBucketHeaderText(point),
          `Successful: ${formatInteger(okCount)}`,
          `Errors: ${formatInteger(point.errors)}`,
          `Total: ${formatInteger(point.requests)}`,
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
        name: "Successful",
        type: "bar" as const,
        stack: "requests",
        barMaxWidth: 28,
        data: successfulData,
      },
      {
        name: "Errors",
        type: "bar" as const,
        stack: "requests",
        barMaxWidth: 28,
        data: errorData,
      },
    ],
  };
}

/**
 * Pure option builder for the "Latency (successful requests)" multi-line chart.
 * Uses distinct indigo shades and line styles (solid, dashed, dotted); null breaks lines cleanly.
 */
export function buildLatencyChartOption(
  points: TimeseriesPoint[],
  interval: TimeseriesInterval,
  colors: ChartThemeColors = DEFAULT_CHART_COLORS,
) {
  const includeDate = interval === "hour" && shouldIncludeDateOnHourlyAxis(points);
  const categories = points.map((p) => formatUtcBucketLabel(p.bucket_start, interval, includeDate));
  const p50Color = colors.secondary;
  const p95Color = colors.primary;
  const p99Color = withAlphaColor(colors.primary, 0.55);

  return {
    animation: false,
    color: [p50Color, p95Color, p99Color],
    tooltip: {
      trigger: "axis" as const,
      renderMode: "richText" as const,
      backgroundColor: colors.card,
      borderColor: colors.border,
      textStyle: { color: colors.text, fontSize: 12 },
      formatter: (rawParams: unknown) => {
        const list = Array.isArray(rawParams) ? (rawParams as AxisTooltipParam[]) : [];
        const firstIdx = list[0]?.dataIndex;
        const point = typeof firstIdx === "number" ? points[firstIdx] : undefined;
        if (!point) return "";
        return [
          getBucketHeaderText(point),
          `p50: ${formatMs(point.p50_latency_ms)}`,
          `p95: ${formatMs(point.p95_latency_ms)}`,
          `p99: ${formatMs(point.p99_latency_ms)}`,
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
      name: "ms",
      nameTextStyle: { color: colors.mutedText, fontSize: 11 },
      axisLabel: { color: colors.mutedText, fontSize: 11 },
      splitLine: { lineStyle: { color: colors.grid } },
    },
    series: [
      {
        name: "p50",
        type: "line" as const,
        connectNulls: false,
        showSymbol: false,
        data: points.map((p) => p.p50_latency_ms),
        lineStyle: { color: p50Color, width: 2, type: "solid" as const },
        itemStyle: { color: p50Color },
      },
      {
        name: "p95",
        type: "line" as const,
        connectNulls: false,
        showSymbol: false,
        data: points.map((p) => p.p95_latency_ms),
        lineStyle: { color: p95Color, width: 2.5, type: "dashed" as const },
        itemStyle: { color: p95Color },
      },
      {
        name: "p99",
        type: "line" as const,
        connectNulls: false,
        showSymbol: false,
        data: points.map((p) => p.p99_latency_ms),
        lineStyle: { color: p99Color, width: 2, type: "dotted" as const },
        itemStyle: { color: p99Color },
      },
    ],
  };
}
