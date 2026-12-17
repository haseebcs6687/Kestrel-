import { useCallback } from "react";
import { EChartCanvas } from "@/components/charts/EChartCanvas";
import type { ChartThemeColors } from "@/components/charts/useChartTheme";
import {
  buildLatencyDistributionAriaLabel,
  buildLatencyDistributionOption,
} from "@/features/performance/performanceChartOptions";
import type { LatencyBucket } from "@/lib/types";

interface LatencyDistributionChartProps {
  buckets: LatencyBucket[];
  successfulRequests: number;
}

export function LatencyDistributionChart({
  buckets,
  successfulRequests,
}: LatencyDistributionChartProps) {
  const ariaLabel = buildLatencyDistributionAriaLabel(buckets, successfulRequests);
  const buildOption = useCallback(
    (colors: ChartThemeColors) =>
      buildLatencyDistributionOption(buckets, successfulRequests, colors),
    [buckets, successfulRequests],
  );

  return (
    <EChartCanvas ariaLabel={ariaLabel} empty={buckets.length === 0} buildOption={buildOption} />
  );
}
