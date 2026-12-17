import { useCallback } from "react";
import { EChartCanvas } from "@/components/charts/EChartCanvas";
import type { ChartThemeColors } from "@/components/charts/useChartTheme";
import {
  buildErrorsChartAriaLabel,
  buildErrorsChartOption,
} from "@/features/performance/performanceChartOptions";
import type { TimeseriesInterval, TimeseriesPoint } from "@/lib/types";

interface ErrorsTimeseriesChartProps {
  points: TimeseriesPoint[];
  interval: TimeseriesInterval;
}

export function ErrorsTimeseriesChart({ points, interval }: ErrorsTimeseriesChartProps) {
  const ariaLabel = buildErrorsChartAriaLabel(points, interval);
  const buildOption = useCallback(
    (colors: ChartThemeColors) => buildErrorsChartOption(points, interval, colors),
    [interval, points],
  );

  return (
    <EChartCanvas ariaLabel={ariaLabel} empty={points.length === 0} buildOption={buildOption} />
  );
}
