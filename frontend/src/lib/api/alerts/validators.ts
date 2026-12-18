import {
  MONEY_8_DECIMALS_REGEX,
  asBoolean,
  asIsoTimestampString,
  asNonEmptyString,
  asNonNegativeInt,
  asNullableIsoTimestampString,
  asNullableString,
  asRecord,
  asString,
  throwContractError,
} from "@/lib/api/contract";
import type {
  AlertComparator,
  AlertEvaluateResponse,
  AlertMetric,
  AlertRead,
  AlertRuleRead,
  AlertSeverity,
  AlertStatus,
  AlertSummaryResponse,
} from "@/lib/types";

const VALID_METRICS: ReadonlySet<string> = new Set<AlertMetric>([
  "error_rate",
  "latency_p95_ms",
  "cost_usd_daily",
  "provider_unhealthy",
]);

const VALID_COMPARATORS: ReadonlySet<string> = new Set<AlertComparator>(["gt", "gte", "eq"]);

const VALID_SEVERITIES: ReadonlySet<string> = new Set<AlertSeverity>([
  "info",
  "warning",
  "critical",
]);

const VALID_STATUSES: ReadonlySet<string> = new Set<AlertStatus>(["firing", "resolved"]);

function asDecimal8String(value: unknown): string {
  const raw = asString(value);
  if (!MONEY_8_DECIMALS_REGEX.test(raw)) {
    throwContractError();
  }
  return raw;
}

function asNullableDecimal8String(value: unknown): string | null {
  if (value === null) return null;
  return asDecimal8String(value);
}

function asPositiveInt(value: unknown): number {
  const parsed = asNonNegativeInt(value);
  if (parsed <= 0) {
    throwContractError();
  }
  return parsed;
}

export function parseAlertRule(raw: unknown): AlertRuleRead {
  const obj = asRecord(raw);
  const metric = asString(obj.metric);
  const comparator = asString(obj.comparator);
  const severity = asString(obj.severity);

  if (
    !VALID_METRICS.has(metric) ||
    !VALID_COMPARATORS.has(comparator) ||
    !VALID_SEVERITIES.has(severity)
  ) {
    throwContractError();
  }

  return {
    id: asNonEmptyString(obj.id),
    workspace_id: asNonEmptyString(obj.workspace_id),
    name: asNonEmptyString(obj.name),
    metric: metric as AlertMetric,
    comparator: comparator as AlertComparator,
    threshold: asDecimal8String(obj.threshold),
    window_minutes: asPositiveInt(obj.window_minutes),
    scope_provider: asNullableString(obj.scope_provider),
    scope_model: asNullableString(obj.scope_model),
    severity: severity as AlertSeverity,
    is_enabled: asBoolean(obj.is_enabled),
    created_by_user_id: asNullableString(obj.created_by_user_id),
    created_at: asIsoTimestampString(obj.created_at),
    updated_at: asIsoTimestampString(obj.updated_at),
  };
}

export function parseAlertRuleList(raw: unknown): AlertRuleRead[] {
  if (!Array.isArray(raw)) {
    throwContractError();
  }
  return raw.map(parseAlertRule);
}

export function parseAlert(raw: unknown): AlertRead {
  const obj = asRecord(raw);
  const metric = asString(obj.metric);
  const comparator = asString(obj.comparator);
  const status = asString(obj.status);
  const severity = asString(obj.severity);

  if (
    !VALID_METRICS.has(metric) ||
    !VALID_COMPARATORS.has(comparator) ||
    !VALID_STATUSES.has(status) ||
    !VALID_SEVERITIES.has(severity)
  ) {
    throwContractError();
  }

  return {
    id: asNonEmptyString(obj.id),
    workspace_id: asNonEmptyString(obj.workspace_id),
    rule_id: asNonEmptyString(obj.rule_id),
    rule_name: asNonEmptyString(obj.rule_name),
    metric: metric as AlertMetric,
    comparator: comparator as AlertComparator,
    threshold: asDecimal8String(obj.threshold),
    dedupe_key: asNonEmptyString(obj.dedupe_key),
    status: status as AlertStatus,
    severity: severity as AlertSeverity,
    summary: asNonEmptyString(obj.summary),
    observed_value: asNullableDecimal8String(obj.observed_value),
    fired_at: asIsoTimestampString(obj.fired_at),
    resolved_at: asNullableIsoTimestampString(obj.resolved_at),
    acknowledged_at: asNullableIsoTimestampString(obj.acknowledged_at),
    acknowledged_by_user_id: asNullableString(obj.acknowledged_by_user_id),
  };
}

export function parseAlertList(raw: unknown): AlertRead[] {
  if (!Array.isArray(raw)) {
    throwContractError();
  }
  return raw.map(parseAlert);
}

export function parseAlertEvaluateResponse(raw: unknown): AlertEvaluateResponse {
  const obj = asRecord(raw);
  return {
    evaluated_rules: asNonNegativeInt(obj.evaluated_rules),
    fired: asNonNegativeInt(obj.fired),
    kept_firing: asNonNegativeInt(obj.kept_firing),
    resolved: asNonNegativeInt(obj.resolved),
    noop: asNonNegativeInt(obj.noop),
  };
}

export function parseAlertSummaryResponse(raw: unknown): AlertSummaryResponse {
  const obj = asRecord(raw);
  return {
    firing_count: asNonNegativeInt(obj.firing_count),
    unacknowledged_firing_count: asNonNegativeInt(obj.unacknowledged_firing_count),
    critical_firing_count: asNonNegativeInt(obj.critical_firing_count),
  };
}
