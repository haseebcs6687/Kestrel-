import { useEffect, useRef } from "react";
import { echarts } from "@/components/charts/echarts";
import { useChartTheme } from "@/components/charts/useChartTheme";
import {
  buildLatencyChartAriaLabel,
  buildLatencyChartOption,
} from "@/features/dashboard/chartOptions";
import type { TimeseriesInterval, TimeseriesPoint } from "@/lib/types";

interface LatencyTimeseriesChartProps {
  points: TimeseriesPoint[];
  interval: TimeseriesInterval;
  overallP95Ms: number | null;
}

export function LatencyTimeseriesChart({
  points,
  interval,
  overallP95Ms,
}: LatencyTimeseriesChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const colors = useChartTheme();
  const ariaLabel = buildLatencyChartAriaLabel(points, interval, overallP95Ms);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || points.length === 0) return;

    const probe = document.createElement("canvas");
    let hasCanvas2d = false;
    try {
      hasCanvas2d = Boolean(probe.getContext("2d"));
    } catch {
      hasCanvas2d = false;
    }
    if (!hasCanvas2d) return;

    let instance: echarts.ECharts | null = null;
    try {
      echarts.getInstanceByDom(el)?.dispose();
      instance = echarts.init(el, undefined, { renderer: "canvas" });
      instance.setOption(buildLatencyChartOption(points, interval, colors));
    } catch {
      return;
    }

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => instance?.resize()) : null;
    observer?.observe(el);

    return () => {
      observer?.disconnect();
      try {
        instance?.dispose();
      } catch {
        // Ignore disposal errors when no canvas context exists.
      }
    };
  }, [colors, interval, points]);

  return <div ref={containerRef} role="img" aria-label={ariaLabel} className="h-64 w-full" />;
}
