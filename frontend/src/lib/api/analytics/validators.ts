import {
  MONEY_8_DECIMALS_REGEX,
  asBoolean,
  asFiniteNumber,
  asIsoDateString,
  asIsoTimestampString,
  asMoneyString,
  asNonNegativeInt,
  asNullableFiniteNumber,
  asNullableMoneyString,
  asNullableString,
  asRecord,
  asString,
  throwContractError,
} from "@/lib/api/contract";
import type {
  AnalyticsFilterEcho,
  AnalyticsPeriod,
  BreakdownBy,
  BreakdownItem,
  BreakdownResponse,
  CostAnomaliesResponse,
  CostAnomalyItem,
  LatencyBucket,
  LatencyDistributionResponse,
  SummaryMetrics,
  SummaryResponse,
  TimeseriesInterval,
  TimeseriesPoint,
  TimeseriesResponse,
  UsageEventRead,
} from "@/lib/types";

export { MONEY_8_DECIMALS_REGEX };

const VALID_INTERVALS: ReadonlySet<string> = new Set<TimeseriesInterval>(["hour", "day"]);
const VALID_BREAKDOWN_BY: ReadonlySet<string> = new Set<BreakdownBy>(["provider", "model", "app"]);

function parseAnalyticsPeriod(raw: unknown): AnalyticsPeriod {
  const obj = asRecord(raw);
  return {
    from: asIsoTimestampString(obj.from),
    to: asIsoTimestampString(obj.to),
  };
}

function parseAnalyticsFilterEcho(raw: unknown): AnalyticsFilterEcho {
  const obj = asRecord(raw);
  return {
    provider: asNullableString(obj.provider),
    model: asNullableString(obj.model),
    app_name: asNullableString(obj.app_name),
  };
}

function parseSummaryMetrics(raw: unknown): SummaryMetrics {
  const obj = asRecord(raw);
  return {
    requests: asNonNegativeInt(obj.requests),
    errors: asNonNegativeInt(obj.errors),
    error_rate: asFiniteNumber(obj.error_rate),
    input_tokens: asNonNegativeInt(obj.input_tokens),
    output_tokens: asNonNegativeInt(obj.output_tokens),
    total_tokens: asNonNegativeInt(obj.total_tokens),
    measured_total_tokens: asNonNegativeInt(obj.measured_total_tokens),
    estimated_total_tokens: asNonNegativeInt(obj.estimated_total_tokens),
    estimated_cost_usd: asMoneyString(obj.estimated_cost_usd),
    priced_requests: asNonNegativeInt(obj.priced_requests),
    unpriced_requests: asNonNegativeInt(obj.unpriced_requests),
    cost_coverage: asNullableFiniteNumber(obj.cost_coverage),
    avg_latency_ms: asNullableFiniteNumber(obj.avg_latency_ms),
    p50_latency_ms: asNullableFiniteNumber(obj.p50_latency_ms),
    p95_latency_ms: asNullableFiniteNumber(obj.p95_latency_ms),
    p99_latency_ms: asNullableFiniteNumber(obj.p99_latency_ms),
  };
}

export function parseSummaryResponse(raw: unknown): SummaryResponse {
  const obj = asRecord(raw);
  return {
    period: parseAnalyticsPeriod(obj.period),
    current: parseSummaryMetrics(obj.current),
    previous: parseSummaryMetrics(obj.previous),
    filters: parseAnalyticsFilterEcho(obj.filters),
  };
}

function parseTimeseriesPoint(raw: unknown): TimeseriesPoint {
  const obj = asRecord(raw);
  return {
    bucket_start: asIsoTimestampString(obj.bucket_start),
    partial: asBoolean(obj.partial),
    requests: asNonNegativeInt(obj.requests),
    errors: asNonNegativeInt(obj.errors),
    error_rate: asFiniteNumber(obj.error_rate),
    input_tokens: asNonNegativeInt(obj.input_tokens),
    output_tokens: asNonNegativeInt(obj.output_tokens),
    total_tokens: asNonNegativeInt(obj.total_tokens),
    estimated_cost_usd: asMoneyString(obj.estimated_cost_usd),
    priced_requests: asNonNegativeInt(obj.priced_requests),
    avg_latency_ms: asNullableFiniteNumber(obj.avg_latency_ms),
    p50_latency_ms: asNullableFiniteNumber(obj.p50_latency_ms),
    p95_latency_ms: asNullableFiniteNumber(obj.p95_latency_ms),
    p99_latency_ms: asNullableFiniteNumber(obj.p99_latency_ms),
  };
}

export function parseTimeseriesResponse(raw: unknown): TimeseriesResponse {
  const obj = asRecord(raw);
  const intervalRaw = asString(obj.interval);
  if (!VALID_INTERVALS.has(intervalRaw)) {
    throwContractError();
  }
  if (!Array.isArray(obj.points)) {
    throwContractError();
  }
  return {
    interval: intervalRaw as TimeseriesInterval,
    points: obj.points.map(parseTimeseriesPoint),
  };
}

function parseBreakdownItem(raw: unknown): BreakdownItem {
  const obj = asRecord(raw);
  return {
    provider: asNullableString(obj.provider),
    model: asNullableString(obj.model),
    app_name: asNullableString(obj.app_name),
    requests: asNonNegativeInt(obj.requests),
    errors: asNonNegativeInt(obj.errors),
    error_rate: asFiniteNumber(obj.error_rate),
    total_tokens: asNonNegativeInt(obj.total_tokens),
    estimated_cost_usd: asMoneyString(obj.estimated_cost_usd),
    priced_requests: asNonNegativeInt(obj.priced_requests),
    avg_latency_ms: asNullableFiniteNumber(obj.avg_latency_ms),
    p50_latency_ms: asNullableFiniteNumber(obj.p50_latency_ms),
    p95_latency_ms: asNullableFiniteNumber(obj.p95_latency_ms),
    share_of_requests: asFiniteNumber(obj.share_of_requests),
  };
}

export function parseBreakdownResponse(raw: unknown): BreakdownResponse {
  const obj = asRecord(raw);
  const byRaw = asString(obj.by);
  if (!VALID_BREAKDOWN_BY.has(byRaw)) {
    throwContractError();
  }
  if (!Array.isArray(obj.items)) {
    throwContractError();
  }
  return {
    by: byRaw as BreakdownBy,
    total_groups: asNonNegativeInt(obj.total_groups),
    items: obj.items.map(parseBreakdownItem),
  };
}

function parseUsageEventItem(raw: unknown): UsageEventRead {
  const obj = asRecord(raw);
  return {
    id: asNonNegativeInt(obj.id),
    occurred_at: asIsoTimestampString(obj.occurred_at),
    received_at: asIsoTimestampString(obj.received_at),
    app_name: asString(obj.app_name),
    provider: asString(obj.provider),
    model: asString(obj.model),
    input_tokens: asNonNegativeInt(obj.input_tokens),
    output_tokens: asNonNegativeInt(obj.output_tokens),
    total_tokens: asNonNegativeInt(obj.total_tokens),
    token_source: asString(obj.token_source),
    latency_ms: asNonNegativeInt(obj.latency_ms),
    status: asString(obj.status),
    error_type: asNullableString(obj.error_type),
    input_price_per_1m_usd: asNullableMoneyString(obj.input_price_per_1m_usd),
    output_price_per_1m_usd: asNullableMoneyString(obj.output_price_per_1m_usd),
    estimated_cost_usd: asNullableMoneyString(obj.estimated_cost_usd),
    cost_basis: asString(obj.cost_basis),
  };
}

export function parseUsageEventsResponse(raw: unknown): UsageEventRead[] {
  if (!Array.isArray(raw)) {
    throwContractError();
  }
  return raw.map(parseUsageEventItem);
}

function parseLatencyBucket(raw: unknown): LatencyBucket {
  const obj = asRecord(raw);
  const upperRaw = obj.upper_ms;
  return {
    lower_ms: asNonNegativeInt(obj.lower_ms),
    upper_ms: upperRaw === null ? null : asNonNegativeInt(upperRaw),
    count: asNonNegativeInt(obj.count),
  };
}

export function parseLatencyDistributionResponse(raw: unknown): LatencyDistributionResponse {
  const obj = asRecord(raw);
  const unit = asString(obj.unit);
  if (unit !== "ms" || !Array.isArray(obj.buckets)) {
    throwContractError();
  }
  return {
    unit: "ms",
    successful_requests: asNonNegativeInt(obj.successful_requests),
    buckets: obj.buckets.map(parseLatencyBucket),
  };
}

function parseCostAnomalyItem(raw: unknown): CostAnomalyItem {
  const obj = asRecord(raw);
  return {
    day: asIsoDateString(obj.day),
    app_name: asString(obj.app_name),
    cost_usd: asMoneyString(obj.cost_usd),
    baseline_usd: asMoneyString(obj.baseline_usd),
    ratio: asNullableFiniteNumber(obj.ratio),
    requests: asNonNegativeInt(obj.requests),
  };
}

export function parseCostAnomaliesResponse(raw: unknown): CostAnomaliesResponse {
  const obj = asRecord(raw);
  const params = asRecord(obj.parameters);
  if (!Array.isArray(obj.anomalies)) {
    throwContractError();
  }
  return {
    parameters: {
      factor: asFiniteNumber(params.factor),
      min_cost_usd: asMoneyString(params.min_cost_usd),
      baseline_days: asNonNegativeInt(params.baseline_days),
    },
    note: asString(obj.note),
    unpriced_requests: asNonNegativeInt(obj.unpriced_requests),
    anomalies: obj.anomalies.map(parseCostAnomalyItem),
  };
}
