import { Badge } from "@/components/ui/badge";
import { formatUsd } from "@/lib/format";
import type { AlertComparator, AlertMetric, AlertSeverity, AlertStatus } from "@/lib/types";

const SEVERITY_MAP: Record<
  AlertSeverity,
  { label: string; variant: "info" | "warning" | "danger" }
> = {
  info: { label: "Info", variant: "info" },
  warning: { label: "Warning", variant: "warning" },
  critical: { label: "Critical", variant: "danger" },
};

const STATUS_MAP: Record<AlertStatus, { label: string; variant: "danger" | "success" }> = {
  firing: { label: "Firing", variant: "danger" },
  resolved: { label: "Resolved", variant: "success" },
};

const METRIC_LABELS: Record<AlertMetric, string> = {
  error_rate: "Error rate",
  latency_p95_ms: "P95 latency (ms)",
  cost_usd_daily: "Daily cost (USD)",
  provider_unhealthy: "Unhealthy providers",
};

const COMPARATOR_SYMBOLS: Record<AlertComparator, string> = {
  gt: ">",
  gte: ">=",
  eq: "=",
};

export function formatAlertMetricLabel(metric: AlertMetric): string {
  return METRIC_LABELS[metric];
}

export function formatComparatorSymbol(comparator: AlertComparator): string {
  return COMPARATOR_SYMBOLS[comparator];
}

export function formatAlertValue(metric: AlertMetric, rawDecimal8: string | null): string {
  if (rawDecimal8 === null) return "—";
  if (metric === "cost_usd_daily") {
    return formatUsd(rawDecimal8);
  }
  const trimmed = rawDecimal8.replace(/\.?0+$/, "");
  if (metric === "latency_p95_ms") {
    return `${trimmed || "0"} ms`;
  }
  if (metric === "error_rate") {
    return trimmed || "0";
  }
  return trimmed || "0";
}

export function AlertSeverityBadge({ severity }: { severity: AlertSeverity }) {
  const entry = SEVERITY_MAP[severity];
  return <Badge variant={entry.variant}>{entry.label}</Badge>;
}

export function AlertStatusBadge({ status }: { status: AlertStatus }) {
  const entry = STATUS_MAP[status];
  return <Badge variant={entry.variant}>{entry.label}</Badge>;
}
