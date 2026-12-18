import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/errors";
import {
  acknowledgeAlert,
  createAlertRule,
  deleteAlertRule,
  evaluateAlertRules,
  getAlertSummary,
  listAlertRules,
  listAlerts,
  updateAlertRule,
  type ListAlertsParams,
} from "@/lib/api/alerts/client";
import type { CreateAlertRuleRequest, UpdateAlertRuleRequest } from "@/lib/types";

export const alertQueryKeys = {
  all: () => ["alerts"] as const,
  rules: () => ["alerts", "rules"] as const,
  list: (params: ListAlertsParams = {}) => ["alerts", "list", params] as const,
  summary: () => ["alerts", "summary"] as const,
};

function shouldRetryAlertQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.kind === "contract") return false;
    if (
      error.kind === "http" &&
      error.status !== null &&
      error.status >= 400 &&
      error.status < 500
    ) {
      return false;
    }
  }
  return failureCount < 1;
}

export function useAlertRules(enabled = true) {
  return useQuery({
    queryKey: alertQueryKeys.rules(),
    queryFn: ({ signal }) => listAlertRules(signal),
    enabled,
    staleTime: 30_000,
    retry: shouldRetryAlertQuery,
  });
}

export function useAlerts(params: ListAlertsParams = {}, enabled = true) {
  return useQuery({
    queryKey: alertQueryKeys.list(params),
    queryFn: ({ signal }) => listAlerts(params, signal),
    enabled,
    staleTime: 15_000,
    retry: shouldRetryAlertQuery,
  });
}

export function useAlertSummary(enabled = true) {
  return useQuery({
    queryKey: alertQueryKeys.summary(),
    queryFn: ({ signal }) => getAlertSummary(signal),
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
}

export function useCreateAlertRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateAlertRuleRequest) => createAlertRule(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: alertQueryKeys.all() });
    },
  });
}

export function useUpdateAlertRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ruleId, payload }: { ruleId: string; payload: UpdateAlertRuleRequest }) =>
      updateAlertRule(ruleId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: alertQueryKeys.all() });
    },
  });
}

export function useDeleteAlertRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ruleId: string) => deleteAlertRule(ruleId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: alertQueryKeys.all() });
    },
  });
}

export function useAcknowledgeAlert() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (alertId: string) => acknowledgeAlert(alertId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: alertQueryKeys.all() });
    },
  });
}

export function useEvaluateAlertRules() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => evaluateAlertRules(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: alertQueryKeys.all() });
    },
  });
}
