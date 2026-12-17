import { useCallback } from "react";
import { EChartCanvas } from "@/components/charts/EChartCanvas";
import type { ChartThemeColors } from "@/components/charts/useChartTheme";
import {
  buildCostBreakdownAriaLabel,
  buildCostBreakdownOption,
} from "@/features/costs/costChartOptions";
import type { BreakdownBy, BreakdownItem } from "@/lib/types";

interface CostBreakdownChartProps {
  items: BreakdownItem[];
  by: BreakdownBy;
}

export function CostBreakdownChart({ items, by }: CostBreakdownChartProps) {
  const ariaLabel = buildCostBreakdownAriaLabel(items, by);
  const buildOption = useCallback(
    (colors: ChartThemeColors) => buildCostBreakdownOption(items, by, colors),
    [by, items],
  );

  return (
    <EChartCanvas ariaLabel={ariaLabel} empty={items.length === 0} buildOption={buildOption} />
  );
}
