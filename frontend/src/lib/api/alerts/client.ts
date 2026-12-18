import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import {
  parseAlert,
  parseAlertEvaluateResponse,
  parseAlertList,
  parseAlertRule,
  parseAlertRuleList,
  parseAlertSummaryResponse,
} from "@/lib/api/alerts/validators";
import type {
  AlertEvaluateResponse,
  AlertRead,
  AlertRuleRead,
  AlertSeverity,
  AlertStatus,
  AlertSummaryResponse,
  CreateAlertRuleRequest,
  UpdateAlertRuleRequest,
} from "@/lib/types";

function requireAlertUuid(rawId: string, label: string): string {
  const trimmed = rawId.trim();
  if (trimmed.length === 0) {
    throw new ApiError({
      status: null,
      kind: "http",
      message: `Invalid ${label} identifier.`,
    });
  }
  return encodeURIComponent(trimmed);
}

export interface ListAlertsParams {
  status?: AlertStatus | null;
  severity?: AlertSeverity | null;
  limit?: number;
}

export async function listAlertRules(signal?: AbortSignal): Promise<AlertRuleRead[]> {
  const raw = await apiFetch<unknown>("/api/v1/alerts/rules", {
    cache: "no-store",
    signal,
  });
  return parseAlertRuleList(raw);
}

export async function createAlertRule(payload: CreateAlertRuleRequest): Promise<AlertRuleRead> {
  const raw = await apiFetch<unknown>("/api/v1/alerts/rules", {
    method: "POST",
    body: payload,
    cache: "no-store",
  });
  return parseAlertRule(raw);
}

export async function updateAlertRule(
  ruleId: string,
  payload: UpdateAlertRuleRequest,
): Promise<AlertRuleRead> {
  const idPart = requireAlertUuid(ruleId, "alert rule");
  const raw = await apiFetch<unknown>(`/api/v1/alerts/rules/${idPart}`, {
    method: "PATCH",
    body: payload,
    cache: "no-store",
  });
  return parseAlertRule(raw);
}

export async function deleteAlertRule(ruleId: string): Promise<void> {
  const idPart = requireAlertUuid(ruleId, "alert rule");
  await apiFetch<void>(`/api/v1/alerts/rules/${idPart}`, {
    method: "DELETE",
    cache: "no-store",
  });
}

export async function listAlerts(
  params: ListAlertsParams = {},
  signal?: AbortSignal,
): Promise<AlertRead[]> {
  const search = new URLSearchParams();
  if (params.status) {
    search.set("status", params.status);
  }
  if (params.severity) {
    search.set("severity", params.severity);
  }
  if (typeof params.limit === "number") {
    search.set("limit", String(params.limit));
  }
  const qs = search.toString();
  const path = qs ? `/api/v1/alerts?${qs}` : "/api/v1/alerts";
  const raw = await apiFetch<unknown>(path, {
    cache: "no-store",
    signal,
  });
  return parseAlertList(raw);
}

export async function acknowledgeAlert(alertId: string): Promise<AlertRead> {
  const idPart = requireAlertUuid(alertId, "alert");
  const raw = await apiFetch<unknown>(`/api/v1/alerts/${idPart}/acknowledge`, {
    method: "POST",
    cache: "no-store",
  });
  return parseAlert(raw);
}

export async function evaluateAlertRules(): Promise<AlertEvaluateResponse> {
  const raw = await apiFetch<unknown>("/api/v1/alerts/evaluate", {
    method: "POST",
    cache: "no-store",
  });
  return parseAlertEvaluateResponse(raw);
}

export async function getAlertSummary(signal?: AbortSignal): Promise<AlertSummaryResponse> {
  const raw = await apiFetch<unknown>("/api/v1/alerts/summary", {
    cache: "no-store",
    signal,
  });
  return parseAlertSummaryResponse(raw);
}
