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
      primary: readVar(styles, "--chart-primary", "rgb(81, 86, 190)"),
      secondary: readVar(styles, "--chart-secondary", "rgb(133, 138, 240)"),
      success: readVar(styles, "--success", "rgb(42, 181, 125)"),
      warning: readVar(styles, "--warning", "rgb(255, 191, 83)"),
      danger: readVar(styles, "--danger", "rgb(253, 98, 94)"),
      text: readVar(styles, "--foreground", "rgb(49, 53, 51)"),
      heading: readVar(styles, "--heading-foreground", "rgb(49, 53, 51)"),
      mutedText: readVar(styles, "--muted-foreground", "rgb(95, 99, 104)"),
      border: readVar(styles, "--border", "rgb(233, 233, 239)"),
      card: readVar(styles, "--card", "rgb(255, 255, 255)"),
      grid: readVar(styles, "--chart-grid", "rgb(233, 233, 239)"),
    };
    // `theme` triggers recomputation after `.dark` class updates on html.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
}
