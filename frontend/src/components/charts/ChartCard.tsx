import { useEffect, useRef } from "react";
import { echarts } from "@/components/charts/echarts";
import { useChartTheme } from "@/components/charts/useChartTheme";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { RangeTabs, type RangeOption } from "@/components/common/RangeTabs";
import { Skeleton } from "@/components/common/Skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface ChartSeriesItem {
  name: string;
  values: number[];
  role?: "primary" | "secondary" | "success" | "warning" | "danger";
}

interface ChartCardProps {
  title: string;
  description?: string;
  type: "line" | "bar";
  categories: string[];
  series: ChartSeriesItem[];
  xAxisLabel: string;
  yAxisLabel: string;
  ariaLabel: string;
  range?: RangeOption;
  onRangeChange?: (range: RangeOption) => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
}

export function ChartCard({
  title,
  description,
  type,
  categories,
  series,
  xAxisLabel,
  yAxisLabel,
  ariaLabel,
  range,
  onRangeChange,
  loading = false,
  error = null,
  onRetry,
  emptyTitle = "No chart data",
  emptyDescription = "No telemetry events match this period yet.",
}: ChartCardProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const colors = useChartTheme();
  const isEmpty = !loading && !error && (categories.length === 0 || series.length === 0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || loading || error || isEmpty) return;

    const canvasProbe = document.createElement("canvas");
    let hasCanvas2d = false;
    try {
      hasCanvas2d = Boolean(canvasProbe.getContext("2d"));
    } catch {
      hasCanvas2d = false;
    }
    if (!hasCanvas2d) return;

    const resolveRoleColor = (role?: ChartSeriesItem["role"], idx = 0) => {
      if (role === "success") return colors.success;
      if (role === "warning") return colors.warning;
      if (role === "danger") return colors.danger;
      if (role === "secondary" || idx > 0) return colors.secondary;
      return colors.primary;
    };

    let instance: echarts.ECharts | null = null;
    try {
      echarts.getInstanceByDom(el)?.dispose();
      instance = echarts.init(el, undefined, { renderer: "canvas" });
      instance.setOption({
        animation: false,
        color: series.map((s, idx) => resolveRoleColor(s.role, idx)),
        tooltip: {
          trigger: "axis",
          backgroundColor: colors.card,
          borderColor: colors.border,
          textStyle: { color: colors.text, fontSize: 12 },
        },
        legend: {
          show: series.length > 1,
          bottom: 0,
          textStyle: { color: colors.mutedText, fontSize: 12 },
        },
        grid: {
          top: 28,
          right: 20,
          bottom: series.length > 1 ? 56 : 44,
          left: 56,
        },
        xAxis: {
          type: "category",
          name: xAxisLabel,
          nameLocation: "middle",
          nameGap: 24,
          nameTextStyle: { color: colors.mutedText, fontSize: 11 },
          data: categories,
          axisLine: { lineStyle: { color: colors.grid } },
          axisLabel: { color: colors.mutedText, fontSize: 11 },
        },
        yAxis: {
          type: "value",
          name: yAxisLabel,
          nameTextStyle: { color: colors.mutedText, fontSize: 11 },
          axisLabel: { color: colors.mutedText, fontSize: 11 },
          splitLine: { lineStyle: { color: colors.grid } },
        },
        series: series.map((s, idx) => ({
          name: s.name,
          type,
          data: s.values,
          smooth: type === "line",
          barMaxWidth: 28,
          itemStyle: { color: resolveRoleColor(s.role, idx) },
          lineStyle: { color: resolveRoleColor(s.role, idx), width: 2 },
        })),
      });
    } catch {
      return;
    }

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            instance?.resize();
          })
        : null;
    observer?.observe(el);

    return () => {
      observer?.disconnect();
      try {
        instance?.dispose();
      } catch {
        // Ignore disposal errors when no canvas context exists.
      }
    };
  }, [categories, colors, error, isEmpty, loading, series, type, xAxisLabel, yAxisLabel]);

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="space-y-1">
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {range && onRangeChange && <RangeTabs value={range} onChange={onRangeChange} />}
      </CardHeader>
      <CardContent>
        {loading && <Skeleton className="h-64 w-full" />}
        {!loading && error && <ErrorState message={error} onRetry={onRetry} />}
        {!loading && !error && isEmpty && (
          <EmptyState title={emptyTitle} description={emptyDescription} />
        )}
        {!loading && !error && !isEmpty && (
          <div ref={containerRef} role="img" aria-label={ariaLabel} className="h-64 w-full" />
        )}
      </CardContent>
    </Card>
  );
}
