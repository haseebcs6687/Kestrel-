import { useEffect, useRef } from "react";
import { echarts } from "@/components/charts/echarts";
import { useChartTheme } from "@/components/charts/useChartTheme";

interface SparklineProps {
  data: number[];
  ariaLabel: string;
  tone?: "primary" | "success" | "danger";
}

export function Sparkline({ data, ariaLabel, tone = "primary" }: SparklineProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const colors = useChartTheme();

  useEffect(() => {
    const el = containerRef.current;
    if (!el || data.length === 0) return;

    const canvasProbe = document.createElement("canvas");
    let hasCanvas2d = false;
    try {
      hasCanvas2d = Boolean(canvasProbe.getContext("2d"));
    } catch {
      hasCanvas2d = false;
    }
    if (!hasCanvas2d) return;

    const stroke =
      tone === "success" ? colors.success : tone === "danger" ? colors.danger : colors.primary;

    let instance: echarts.ECharts | null = null;
    try {
      echarts.getInstanceByDom(el)?.dispose();
      instance = echarts.init(el, undefined, { renderer: "canvas" });
      instance.setOption({
        animation: false,
        grid: { top: 4, right: 2, bottom: 4, left: 2 },
        xAxis: {
          type: "category",
          show: false,
          boundaryGap: false,
          data: data.map((_, idx) => idx),
        },
        yAxis: {
          type: "value",
          show: false,
          min: (val: { min: number }) => val.min * 0.9,
        },
        tooltip: { show: false },
        series: [
          {
            type: "line",
            data,
            showSymbol: false,
            smooth: true,
            lineStyle: { color: stroke, width: 2 },
          },
        ],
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
  }, [colors.danger, colors.primary, colors.success, data, tone]);

  return <div ref={containerRef} role="img" aria-label={ariaLabel} className="h-11 w-full" />;
}
