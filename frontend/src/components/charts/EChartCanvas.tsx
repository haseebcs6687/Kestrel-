import { useEffect, useRef } from "react";
import { echarts } from "@/components/charts/echarts";
import { useChartTheme, type ChartThemeColors } from "@/components/charts/useChartTheme";

interface EChartCanvasProps {
  ariaLabel: string;
  className?: string;
  empty?: boolean;
  buildOption: (colors: ChartThemeColors) => Record<string, unknown>;
}

/**
 * Reusable ECharts canvas mount + ResizeObserver wrapper.
 * Only renders into real 2D canvas contexts so jsdom/SSR environments never throw.
 */
export function EChartCanvas({
  ariaLabel,
  className = "h-64 w-full",
  empty = false,
  buildOption,
}: EChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const colors = useChartTheme();

  useEffect(() => {
    const el = containerRef.current;
    if (!el || empty) return;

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
      instance.setOption(buildOption(colors));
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
  }, [buildOption, colors, empty]);

  return <div ref={containerRef} role="img" aria-label={ariaLabel} className={className} />;
}
