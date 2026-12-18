/**
 * Frontend API contract types mirrored manually from FastAPI backend Pydantic schemas.
 * (Generating these directly from OpenAPI is a planned later improvement.)
 *
 * Backend source mappings:
 * - LoginRequest, RegisterRequest, TokenResponse, UserRead, WorkspaceRead, MeResponse:
 *   backend/app/modules/auth/schemas.py
 * - Role values ("admin" | "viewer"):
 *   backend/app/modules/auth/models.py
 * - Auth endpoints (/api/v1/auth/register, /login, /refresh, /logout, /me) & CSRF header:
 *   backend/app/modules/auth/router.py, backend/app/core/config.py
 * - Sanitized HTTP 422 detail shape ({ detail: [{ type, loc, msg }] }):
 *   backend/app/main.py
 */

/** backend/app/modules/auth/models.py -> Role */
export type UserRole = "admin" | "viewer" | (string & {});

/** backend/app/modules/auth/schemas.py -> LoginRequest */
export interface LoginRequest {
  email: string;
  password: string;
}

/** backend/app/modules/auth/schemas.py -> RegisterRequest */
export interface RegisterRequest {
  email: string;
  password: string;
  workspace_name: string;
}

/** backend/app/modules/auth/schemas.py -> TokenResponse */
export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

/** backend/app/modules/auth/schemas.py -> UserRead */
export interface UserRead {
  id: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  workspace_id: string;
  created_at: string;
  last_login_at: string | null;
}

/** backend/app/modules/auth/schemas.py -> WorkspaceRead */
export interface WorkspaceRead {
  id: string;
  name: string;
  slug: string;
}

/** backend/app/modules/auth/schemas.py -> MeResponse */
export interface MeResponse extends UserRead {
  workspace: WorkspaceRead;
}

/** backend/app/main.py -> validation_exception_handler */
export interface ValidationErrorDetailItem {
  type: string;
  loc: Array<string | number>;
  msg: string;
}

/** backend/app/modules/auth/router.py & backend/app/main.py */
export interface ApiErrorBody {
  detail?: string | ValidationErrorDetailItem[];
}

/** backend/app/modules/analytics/schemas.py -> AnalyticsPeriod */
export interface AnalyticsPeriod {
  from: string;
  to: string;
}

/** backend/app/modules/analytics/schemas.py -> AnalyticsFilterEcho */
export interface AnalyticsFilterEcho {
  provider: string | null;
  model: string | null;
  app_name: string | null;
}

/** backend/app/modules/analytics/schemas.py -> SummaryMetrics */
export interface SummaryMetrics {
  requests: number;
  errors: number;
  error_rate: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  measured_total_tokens: number;
  estimated_total_tokens: number;
  estimated_cost_usd: string;
  priced_requests: number;
  unpriced_requests: number;
  cost_coverage: number | null;
  avg_latency_ms: number | null;
  p50_latency_ms: number | null;
  p95_latency_ms: number | null;
  p99_latency_ms: number | null;
}

/** backend/app/modules/analytics/schemas.py -> SummaryResponse */
export interface SummaryResponse {
  period: AnalyticsPeriod;
  current: SummaryMetrics;
  previous: SummaryMetrics;
  filters: AnalyticsFilterEcho;
}

/** backend/app/modules/analytics/schemas.py -> TimeseriesResponse.interval */
export type TimeseriesInterval = "hour" | "day";

/** backend/app/modules/analytics/schemas.py -> TimeseriesPoint */
export interface TimeseriesPoint {
  bucket_start: string;
  partial: boolean;
  requests: number;
  errors: number;
  error_rate: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  estimated_cost_usd: string;
  priced_requests: number;
  avg_latency_ms: number | null;
  p50_latency_ms: number | null;
  p95_latency_ms: number | null;
  p99_latency_ms: number | null;
}

/** backend/app/modules/analytics/schemas.py -> TimeseriesResponse */
export interface TimeseriesResponse {
  interval: TimeseriesInterval;
  points: TimeseriesPoint[];
}

/** backend/app/modules/analytics/schemas.py -> BreakdownResponse.by */
export type BreakdownBy = "provider" | "model" | "app";

/** backend/app/modules/analytics/params.py -> BreakdownParams.sort */
export type BreakdownSort = "requests" | "cost" | "tokens" | "errors" | "p95";

/** backend/app/modules/analytics/schemas.py -> BreakdownItem */
export interface BreakdownItem {
  provider: string | null;
  model: string | null;
  app_name: string | null;
  requests: number;
  errors: number;
  error_rate: number;
  total_tokens: number;
  estimated_cost_usd: string;
  priced_requests: number;
  avg_latency_ms: number | null;
  p50_latency_ms: number | null;
  p95_latency_ms: number | null;
  share_of_requests: number;
}

/** backend/app/modules/analytics/schemas.py -> BreakdownResponse */
export interface BreakdownResponse {
  by: BreakdownBy;
  total_groups: number;
  items: BreakdownItem[];
}

/** backend/app/modules/analytics/schemas.py -> LatencyBucket */
export interface LatencyBucket {
  lower_ms: number;
  upper_ms: number | null;
  count: number;
}

/** backend/app/modules/analytics/schemas.py -> LatencyDistributionResponse */
export interface LatencyDistributionResponse {
  unit: "ms";
  successful_requests: number;
  buckets: LatencyBucket[];
}

/** backend/app/modules/analytics/schemas.py -> CostAnomalyItem */
export interface CostAnomalyItem {
  day: string;
  app_name: string;
  cost_usd: string;
  baseline_usd: string;
  ratio: number | null;
  requests: number;
}

/** backend/app/modules/analytics/schemas.py -> CostAnomaliesResponse */
export interface CostAnomaliesResponse {
  parameters: {
    factor: number;
    min_cost_usd: string;
    baseline_days: number;
  };
  note: string;
  unpriced_requests: number;
  anomalies: CostAnomalyItem[];
}

/** backend/app/modules/usage/schemas.py -> UsageEventRead */
export interface UsageEventRead {
  id: number;
  occurred_at: string;
  received_at: string;
  app_name: string;
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  token_source: string;
  latency_ms: number;
  status: string;
  error_type: string | null;
  input_price_per_1m_usd: string | null;
  output_price_per_1m_usd: string | null;
  estimated_cost_usd: string | null;
  cost_basis: string;
}

/** backend/app/modules/pricing/schemas.py -> PriceCreate */
export interface CreatePriceRequest {
  provider: string;
  model: string;
  input_per_1m_usd: string;
  output_per_1m_usd: string;
  source_url: string;
  effective_from: string;
}

/** backend/app/modules/pricing/schemas.py -> PriceRead */
export interface PriceRead {
  id: string;
  provider: string;
  model: string;
  input_per_1m_usd: string;
  output_per_1m_usd: string;
  source_url: string;
  effective_from: string;
  created_by_user_id: string | null;
  created_at: string;
}

/** backend/app/modules/pricing/schemas.py -> UnpricedModelItem */
export interface UnpricedModelRead {
  provider: string;
  model: string;
  event_count: number;
  first_seen_at: string;
  last_seen_at: string;
}

/** backend/app/modules/pricing/schemas.py -> BackfillRequest */
export interface BackfillRequest {
  provider?: string | null;
  model?: string | null;
  from_date?: string | null;
  to_date?: string | null;
}

/** backend/app/modules/pricing/schemas.py -> BackfillResponse */
export interface BackfillResponse {
  updated: number;
  skipped: number;
  more_available: boolean;
}

/** backend/app/modules/api_keys/schemas.py -> CreateApiKeyRequest */
export interface CreateApiKeyRequest {
  name: string;
}

/** backend/app/modules/api_keys/schemas.py -> ApiKeyCreatedResponse */
export interface ApiKeyCreatedResponse {
  id: string;
  name: string;
  key_prefix: string;
  key: string;
  created_at: string;
}

/** backend/app/modules/api_keys/schemas.py -> ApiKeyRead */
export interface ApiKeyRead {
  id: string;
  name: string;
  key_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_by_user_id: string | null;
}

/** backend/app/modules/providers/schemas.py -> ProviderTypeLiteral */
export type ProviderType = "openai_compatible" | "gemini" | "ollama";

/** backend/app/modules/providers/schemas.py -> HealthStatusLiteral */
export type ProviderCheckStatus = "healthy" | "degraded" | "unhealthy";

/** backend/app/modules/providers/schemas.py -> LatestHealthStatusLiteral */
export type ProviderHealthStatus = ProviderCheckStatus | "unchecked";

/** backend/app/modules/providers/schemas.py -> ProviderConnectionRead */
export interface ProviderConnectionRead {
  id: string;
  name: string;
  provider_type: ProviderType;
  base_url: string | null;
  default_model: string | null;
  has_api_key: boolean;
  is_enabled: boolean;
  created_by_user_id: string | null;
  created_at: string;
  updated_at: string;
  latest_status: ProviderHealthStatus;
  last_checked_at: string | null;
  latest_latency_ms: number | null;
  latest_error_type: string | null;
}

/** backend/app/modules/providers/schemas.py -> ProviderHealthCheckRead */
export interface ProviderHealthCheckRead {
  id: string;
  provider_connection_id: string;
  status: ProviderCheckStatus;
  latency_ms: number | null;
  error_type: string | null;
  checked_at: string;
}

/** backend/app/modules/providers/schemas.py -> ProviderCreate */
export interface CreateProviderRequest {
  name: string;
  provider_type: ProviderType;
  base_url?: string | null;
  default_model?: string | null;
  api_key?: string | null;
  is_enabled?: boolean;
}

/** backend/app/modules/providers/schemas.py -> ProviderUpdate */
export interface UpdateProviderRequest {
  name?: string;
  base_url?: string | null;
  default_model?: string | null;
  api_key?: string | null;
  clear_api_key?: boolean;
  is_enabled?: boolean;
}

/** backend/app/modules/alerts/schemas.py -> AlertMetricLiteral */
export type AlertMetric = "error_rate" | "latency_p95_ms" | "cost_usd_daily" | "provider_unhealthy";

/** backend/app/modules/alerts/schemas.py -> AlertComparatorLiteral */
export type AlertComparator = "gt" | "gte" | "eq";

/** backend/app/modules/alerts/schemas.py -> AlertSeverityLiteral */
export type AlertSeverity = "info" | "warning" | "critical";

/** backend/app/modules/alerts/schemas.py -> AlertStatusLiteral */
export type AlertStatus = "firing" | "resolved";

/** backend/app/modules/alerts/schemas.py -> AlertRuleRead */
export interface AlertRuleRead {
  id: string;
  workspace_id: string;
  name: string;
  metric: AlertMetric;
  comparator: AlertComparator;
  threshold: string;
  window_minutes: number;
  scope_provider: string | null;
  scope_model: string | null;
  severity: AlertSeverity;
  is_enabled: boolean;
  created_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

/** backend/app/modules/alerts/schemas.py -> AlertRuleCreate */
export interface CreateAlertRuleRequest {
  name: string;
  metric: AlertMetric;
  comparator: AlertComparator;
  threshold: string;
  window_minutes: number;
  scope_provider?: string | null;
  scope_model?: string | null;
  severity: AlertSeverity;
  is_enabled?: boolean;
}

/** backend/app/modules/alerts/schemas.py -> AlertRuleUpdate */
export interface UpdateAlertRuleRequest {
  name?: string;
  metric?: AlertMetric;
  comparator?: AlertComparator;
  threshold?: string;
  window_minutes?: number;
  scope_provider?: string | null;
  scope_model?: string | null;
  severity?: AlertSeverity;
  is_enabled?: boolean;
}

/** backend/app/modules/alerts/schemas.py -> AlertRead */
export interface AlertRead {
  id: string;
  workspace_id: string;
  rule_id: string;
  rule_name: string;
  metric: AlertMetric;
  comparator: AlertComparator;
  threshold: string;
  dedupe_key: string;
  status: AlertStatus;
  severity: AlertSeverity;
  summary: string;
  observed_value: string | null;
  fired_at: string;
  resolved_at: string | null;
  acknowledged_at: string | null;
  acknowledged_by_user_id: string | null;
}

/** backend/app/modules/alerts/schemas.py -> AlertEvaluateResponse */
export interface AlertEvaluateResponse {
  evaluated_rules: number;
  fired: number;
  kept_firing: number;
  resolved: number;
  noop: number;
}

/** backend/app/modules/alerts/schemas.py -> AlertSummaryResponse */
export interface AlertSummaryResponse {
  firing_count: number;
  unacknowledged_firing_count: number;
  critical_firing_count: number;
}

/** backend/app/modules/users/schemas.py -> CreateUserRequest */
export interface CreateUserRequest {
  email: string;
  password: string;
  role: "admin" | "viewer";
}

/** backend/app/modules/users/schemas.py -> UpdateUserRequest */
export interface UpdateUserRequest {
  role?: "admin" | "viewer";
  is_active?: boolean;
}

/** backend/app/modules/users/schemas.py -> SetPasswordRequest */
export interface SetPasswordRequest {
  new_password: string;
}

/** backend/app/modules/auth/schemas.py -> ChangePasswordRequest */
export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}

/** backend/app/modules/audit/schemas.py -> AuditLogRead */
export interface AuditLogRead {
  id: number;
  workspace_id: string;
  actor_type: string;
  actor_user_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  request_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}
