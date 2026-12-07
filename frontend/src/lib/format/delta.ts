import type { DeltaDirection, DeltaPolarity } from "@/components/common/DeltaBadge";
import { formatPercent, formatPercentagePoints } from "@/lib/format/number";

export type DeltaMetric = "requests" | "tokens" | "cost" | "error_rate" | "latency";

export interface CostCoverageComparison {
  current: number | null;
  previous: number | null;
  previousRequests?: number;
}

export type DeltaDescriptor =
  | { kind: "none" }
  | { kind: "new"; value: "New"; direction: "flat"; polarity: "neutral" }
  | { kind: "not_comparable"; label: "Not comparable"; reason: "price coverage changed" }
  | {
      kind: "value";
      value: string;
      direction: DeltaDirection;
      polarity: DeltaPolarity;
    };

/**
 * Compute relative ratio change `(current - previous) / previous`.
 * Returns `null` when `previous` is zero or non-finite.
 */
export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) {
    return null;
  }
  return (current - previous) / previous;
}

function resolvePolarity(metric: DeltaMetric): DeltaPolarity {
  if (metric === "requests" || metric === "tokens") {
    return "neutral";
  }
  return "lower_is_better";
}

function hasCoverageDrift(coverages?: CostCoverageComparison): boolean {
  if (!coverages) {
    return true;
  }
  if (coverages.previousRequests === 0) {
    return false;
  }
  if (coverages.current === null || coverages.previous === null) {
    return true;
  }
  // Compare integer basis points (0..10000) to avoid IEEE-754 drift such as |0.9 - 0.8| > 0.1.
  const diffBps = Math.round(Math.abs(coverages.current - coverages.previous) * 10_000);
  return diffBps > 1000;
}

/**
 * Derive period-over-period delta badge presentation policy for a KPI metric.
 */
export function deltaFor(
  metric: DeltaMetric,
  current: number | null,
  previous: number | null,
  coverages?: CostCoverageComparison,
): DeltaDescriptor {
  if (current === null || previous === null) {
    return { kind: "none" };
  }

  if (current === 0 && previous === 0) {
    return { kind: "none" };
  }

  if (metric === "cost" && hasCoverageDrift(coverages)) {
    return {
      kind: "not_comparable",
      label: "Not comparable",
      reason: "price coverage changed",
    };
  }

  if (previous === 0 && current > 0) {
    return {
      kind: "new",
      value: "New",
      direction: "flat",
      polarity: "neutral",
    };
  }

  const polarity = resolvePolarity(metric);
  const diff = current - previous;
  const direction: DeltaDirection = diff > 0 ? "up" : diff < 0 ? "down" : "flat";

  if (metric === "error_rate") {
    return {
      kind: "value",
      value: formatPercentagePoints(diff, 2),
      direction,
      polarity,
    };
  }

  const ratioChange = percentChange(current, previous);
  if (ratioChange === null) {
    return { kind: "none" };
  }

  return {
    kind: "value",
    value: formatPercent(Math.abs(ratioChange), 1),
    direction,
    polarity,
  };
}
