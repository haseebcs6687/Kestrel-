import { DEFAULT_CHART_COLORS, type ChartThemeColors } from "@/components/charts/useChartTheme";
import {
  shouldIncludeDateOnHourlyAxis,
  type AxisTooltipParam,
} from "@/features/dashboard/chartOptions";
import {
  formatCompactNumber,
  formatInteger,
  formatUsd,
  formatUtcBucketLabel,
  formatUtcDateTime,
  usdStringToChartValue,
} from "@/lib/format";
import type { BreakdownBy, BreakdownItem, TimeseriesInterval, TimeseriesPoint } from "@/lib/types";

export function buildCostTimeseriesAriaLabel(
  points: TimeseriesPoint[],
  interval: TimeseriesInterval,
  totalCostUsd: string,
): string {
  const unitLabel = interval === "hour" ? "per hour" : "per day";
  const spanLabel = interval === "hour" ? `${points.length} hours` : `${points.length} days`;
  return `Estimated cost ${unitLabel}, ${spanLabel}, total ${formatUsd(totalCostUsd)}`;
}

/**
 * Pure option builder for the "Cost over time" bar chart.
 * Formats displayed USD strictly from the validated string payload (ADR-049) with renderMode "richText".
 */
export function buildCostTimeseriesOption(
  points: TimeseriesPoint[],
  interval: TimeseriesInterval,
  colors: ChartThemeColors = DEFAULT_CHART_COLORS,
) {
  const includeDate = interval === "hour" && shouldIncludeDateOnHourlyAxis(points);
  const categories = points.map((p) => formatUtcBucketLabel(p.bucket_start, interval, includeDate));
  const data = points.map((p) => ({
    value: usdStringToChartValue(p.estimated_cost_usd),
    itemStyle: {
      color: colors.primary,
      opacity: p.partial ? 0.45 : 1,
    },
  }));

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
        const point = typeof firstIdx === "number" ? points[firstIdx] : undefined;
        if (!point) return "";
        const header = formatUtcDateTime(point.bucket_start);
        return [
          point.partial ? `${header} (partial)` : header,
          `Est. cost: ${formatUsd(point.estimated_cost_usd)}`,
          `Priced requests: ${formatInteger(point.priced_requests)}`,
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
      left: 64,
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
      name: "USD",
      nameTextStyle: { color: colors.mutedText, fontSize: 11 },
      axisLabel: {
        color: colors.mutedText,
        fontSize: 11,
        formatter: (value: number) => `$${value}`,
      },
      splitLine: { lineStyle: { color: colors.grid } },
    },
    series: [
      {
        name: "Estimated cost",
        type: "bar" as const,
        barMaxWidth: 28,
        data,
      },
    ],
  };
}

export function formatBreakdownLabel(item: BreakdownItem, by: BreakdownBy): string {
  if (by === "provider") return item.provider ?? "Unknown";
  if (by === "model") {
    return item.provider
      ? `${item.provider} / ${item.model ?? "Unknown"}`
      : (item.model ?? "Unknown");
  }
  return item.app_name ?? "Unknown";
}

export function buildCostBreakdownAriaLabel(items: BreakdownItem[], by: BreakdownBy): string {
  const groupLabel = by === "provider" ? "provider" : by === "model" ? "model" : "application";
  return `Estimated cost breakdown by ${groupLabel}, showing ${formatInteger(items.length)} entries`;
}

/**
 * Pure option builder for cost breakdown bar charts by provider or model.
 * Uses only formatted USD and request counts in custom tooltip text (no API string injection).
 */
export function buildCostBreakdownOption(
  items: BreakdownItem[],
  by: BreakdownBy,
  colors: ChartThemeColors = DEFAULT_CHART_COLORS,
) {
  const categories = items.map((item) => formatBreakdownLabel(item, by));
  const data = items.map((item) => usdStringToChartValue(item.estimated_cost_usd));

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
        const item = typeof firstIdx === "number" ? items[firstIdx] : undefined;
        if (!item) return "";
        return [
          `Rank #${firstIdx! + 1}`,
          `Est. cost: ${formatUsd(item.estimated_cost_usd)}`,
          `Priced: ${formatCompactNumber(item.priced_requests)} / ${formatCompactNumber(item.requests)}`,
        ].join("\n");
      },
    },
    grid: {
      top: 24,
      right: 24,
      bottom: 48,
      left: 64,
    },
    xAxis: {
      type: "category" as const,
      data: categories,
      axisLine: { lineStyle: { color: colors.grid } },
      axisLabel: {
        color: colors.mutedText,
        fontSize: 11,
        rotate: categories.length > 4 ? 20 : 0,
      },
    },
    yAxis: {
      type: "value" as const,
      name: "USD",
      nameTextStyle: { color: colors.mutedText, fontSize: 11 },
      axisLabel: {
        color: colors.mutedText,
        fontSize: 11,
        formatter: (value: number) => `$${value}`,
      },
      splitLine: { lineStyle: { color: colors.grid } },
    },
    series: [
      {
        name: "Estimated cost",
        type: "bar" as const,
        barMaxWidth: 32,
        data,
        itemStyle: { color: colors.primary },
      },
    ],
  };
}
