import { useMemo } from "react";
import { useTheme } from "@/app/theme";

export interface ChartThemeColors {
  primary: string;
  secondary: string;
  success: string;
  warning: string;
  danger: string;
  text: string;
  heading: string;
  mutedText: string;
  border: string;
  card: string;
  grid: string;
}

export const DEFAULT_CHART_COLORS: ChartThemeColors = {
  primary: "rgb(81, 86, 190)",
  secondary: "rgb(133, 138, 240)",
  success: "rgb(42, 181, 125)",
  warning: "rgb(255, 191, 83)",
  danger: "rgb(253, 98, 94)",
  text: "rgb(49, 53, 51)",
  heading: "rgb(49, 53, 51)",
  mutedText: "rgb(95, 99, 104)",
  border: "rgb(233, 233, 239)",
  card: "rgb(255, 255, 255)",
  grid: "rgb(233, 233, 239)",
};

function readVar(styles: CSSStyleDeclaration | null, name: string, fallback: string): string {
  const value = styles?.getPropertyValue(name).trim();
  return value || fallback;
}

export function useChartTheme(): ChartThemeColors {
  const { theme } = useTheme();

  return useMemo(() => {
    const styles =
      typeof window !== "undefined" ? window.getComputedStyle(document.documentElement) : null;

    return {
      primary: readVar(styles, "--chart-primary", DEFAULT_CHART_COLORS.primary),
      secondary: readVar(styles, "--chart-secondary", DEFAULT_CHART_COLORS.secondary),
      success: readVar(styles, "--success", DEFAULT_CHART_COLORS.success),
      warning: readVar(styles, "--warning", DEFAULT_CHART_COLORS.warning),
      danger: readVar(styles, "--danger", DEFAULT_CHART_COLORS.danger),
      text: readVar(styles, "--foreground", DEFAULT_CHART_COLORS.text),
      heading: readVar(styles, "--heading-foreground", DEFAULT_CHART_COLORS.heading),
      mutedText: readVar(styles, "--muted-foreground", DEFAULT_CHART_COLORS.mutedText),
      border: readVar(styles, "--border", DEFAULT_CHART_COLORS.border),
      card: readVar(styles, "--card", DEFAULT_CHART_COLORS.card),
      grid: readVar(styles, "--chart-grid", DEFAULT_CHART_COLORS.grid),
    };
    // `theme` triggers recomputation after `.dark` class updates on html.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
}
