import { useCallback } from "react";
import { EChartCanvas } from "@/components/charts/EChartCanvas";
import type { ChartThemeColors } from "@/components/charts/useChartTheme";
import {
  buildCostTimeseriesAriaLabel,
  buildCostTimeseriesOption,
} from "@/features/costs/costChartOptions";
import type { TimeseriesInterval, TimeseriesPoint } from "@/lib/types";

interface CostTimeseriesChartProps {
  points: TimeseriesPoint[];
  interval: TimeseriesInterval;
  totalCostUsd: string;
}

export function CostTimeseriesChart({ points, interval, totalCostUsd }: CostTimeseriesChartProps) {
  const ariaLabel = buildCostTimeseriesAriaLabel(points, interval, totalCostUsd);
  const buildOption = useCallback(
    (colors: ChartThemeColors) => buildCostTimeseriesOption(points, interval, colors),
    [interval, points],
  );

  return (
    <EChartCanvas ariaLabel={ariaLabel} empty={points.length === 0} buildOption={buildOption} />
  );
}
