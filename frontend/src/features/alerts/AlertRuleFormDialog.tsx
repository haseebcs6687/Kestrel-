import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { ApiError } from "@/lib/api/errors";
import type {
  AlertComparator,
  AlertMetric,
  AlertRuleRead,
  AlertSeverity,
  CreateAlertRuleRequest,
  UpdateAlertRuleRequest,
} from "@/lib/types";
import {
  validateAlertRuleName,
  validateAlertThreshold,
  validateAlertWindowMinutes,
  validateOptionalModelName,
  validateOptionalScopeProvider,
} from "@/lib/validation/setupForms";

const METRIC_THRESHOLD_HINTS: Record<AlertMetric, string> = {
  error_rate: "Ratio between 0 and 1 (for example 0.05 equals a 5% error rate).",
  latency_p95_ms: "Successful request 95th-percentile latency in milliseconds (for example 1500).",
  cost_usd_daily: "Total estimated spend in USD inside the lookback window (for example 25.00).",
  provider_unhealthy:
    "Count of enabled providers whose latest health probe is unhealthy (usually 1).",
};

interface AlertRuleFormDialogProps {
  open: boolean;
  target: AlertRuleRead | null;
  submitting: boolean;
  onOpenChange: (next: boolean) => void;
  onCreate: (payload: CreateAlertRuleRequest) => Promise<void>;
  onUpdate: (ruleId: string, payload: UpdateAlertRuleRequest) => Promise<void>;
}

export function AlertRuleFormDialog({
  open,
  target,
  submitting,
  onOpenChange,
  onCreate,
  onUpdate,
}: AlertRuleFormDialogProps) {
  const isEdit = target !== null;

  const [name, setName] = useState("");
  const [metric, setMetric] = useState<AlertMetric>("error_rate");
  const [comparator, setComparator] = useState<AlertComparator>("gt");
  const [threshold, setThreshold] = useState("0.05");
  const [windowMinutes, setWindowMinutes] = useState("60");
  const [severity, setSeverity] = useState<AlertSeverity>("warning");
  const [scopeProvider, setScopeProvider] = useState("");
  const [scopeModel, setScopeModel] = useState("");
  const [isEnabled, setIsEnabled] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function resetFields(nextTarget: AlertRuleRead | null) {
    setName(nextTarget?.name ?? "");
    const nextMetric = nextTarget?.metric ?? "error_rate";
    setMetric(nextMetric);
    setComparator(nextTarget?.comparator ?? "gt");
    setThreshold(nextTarget ? nextTarget.threshold.replace(/\.?0+$/, "") || "0" : "0.05");
    setWindowMinutes(nextTarget ? String(nextTarget.window_minutes) : "60");
    setSeverity(nextTarget?.severity ?? "warning");
    setScopeProvider(nextTarget?.scope_provider ?? "");
    setScopeModel(nextTarget?.scope_model ?? "");
    setIsEnabled(nextTarget?.is_enabled ?? true);
    setFormError(null);
    setFieldErrors({});
  }

  const [lastSyncKey, setLastSyncKey] = useState<string>("closed");
  const currentSyncKey = open ? (target ? `edit:${target.id}` : "create") : "closed";
  if (currentSyncKey !== lastSyncKey) {
    setLastSyncKey(currentSyncKey);
    if (open) {
      resetFields(target);
    }
  }

  function handleMetricChange(nextMetric: AlertMetric) {
    setMetric(nextMetric);
    if (!isEdit) {
      if (nextMetric === "cost_usd_daily") {
        setWindowMinutes("1440");
        setThreshold("25.00");
      } else if (nextMetric === "latency_p95_ms") {
        setWindowMinutes("60");
        setThreshold("1500");
      } else if (nextMetric === "provider_unhealthy") {
        setWindowMinutes("60");
        setThreshold("1");
      } else {
        setWindowMinutes("60");
        setThreshold("0.05");
      }
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const nextFieldErrors: Record<string, string> = {};
    const nameResult = validateAlertRuleName(name);
    if (!nameResult.ok) nextFieldErrors.name = nameResult.error;

    const thresholdResult = validateAlertThreshold(threshold);
    if (!thresholdResult.ok) nextFieldErrors.threshold = thresholdResult.error;

    const windowResult = validateAlertWindowMinutes(windowMinutes);
    if (!windowResult.ok) nextFieldErrors.window_minutes = windowResult.error;

    const providerResult = validateOptionalScopeProvider(scopeProvider);
    if (!providerResult.ok) nextFieldErrors.scope_provider = providerResult.error;

    const modelResult = validateOptionalModelName(scopeModel);
    if (!modelResult.ok) nextFieldErrors.scope_model = modelResult.error;

    if (
      Object.keys(nextFieldErrors).length > 0 ||
      !nameResult.ok ||
      !thresholdResult.ok ||
      !windowResult.ok ||
      !providerResult.ok ||
      !modelResult.ok
    ) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    try {
      if (isEdit && target) {
        const updatePayload: UpdateAlertRuleRequest = {
          name: nameResult.value,
          metric,
          comparator,
          threshold: thresholdResult.value,
          window_minutes: windowResult.value,
          scope_provider: providerResult.value,
          scope_model: modelResult.value,
          severity,
          is_enabled: isEnabled,
        };
        await onUpdate(target.id, updatePayload);
      } else {
        const createPayload: CreateAlertRuleRequest = {
          name: nameResult.value,
          metric,
          comparator,
          threshold: thresholdResult.value,
          window_minutes: windowResult.value,
          scope_provider: providerResult.value,
          scope_model: modelResult.value,
          severity,
          is_enabled: isEnabled,
        };
        await onCreate(createPayload);
      }
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors(err.fieldErrors);
      }
      setFormError(getSafeDashboardErrorMessage(err));
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!submitting ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit alert rule" : "Create alert rule"}</DialogTitle>
          <DialogDescription>
            Configure a workspace threshold rule evaluated periodically by the background worker and
            on demand.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="alert-rule-name" className="text-sm font-medium text-foreground">
              Rule name
            </label>
            <input
              id="alert-rule-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="High error rate on production"
              disabled={submitting}
              className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
            />
            {fieldErrors.name && <p className="text-xs text-danger-fg">{fieldErrors.name}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="alert-rule-metric" className="text-sm font-medium text-foreground">
                Metric
              </label>
              <select
                id="alert-rule-metric"
                value={metric}
                onChange={(event) => handleMetricChange(event.target.value as AlertMetric)}
                disabled={submitting}
                className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
              >
                <option value="error_rate">Error rate (0-1 ratio)</option>
                <option value="latency_p95_ms">P95 latency (ms)</option>
                <option value="cost_usd_daily">Daily cost (USD)</option>
                <option value="provider_unhealthy">Unhealthy providers (count)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="alert-rule-severity" className="text-sm font-medium text-foreground">
                Severity
              </label>
              <select
                id="alert-rule-severity"
                value={severity}
                onChange={(event) => setSeverity(event.target.value as AlertSeverity)}
                disabled={submitting}
                className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
              >
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label
                htmlFor="alert-rule-comparator"
                className="text-sm font-medium text-foreground"
              >
                Condition
              </label>
              <select
                id="alert-rule-comparator"
                value={comparator}
                onChange={(event) => setComparator(event.target.value as AlertComparator)}
                disabled={submitting}
                className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
              >
                <option value="gt">&gt; (greater than)</option>
                <option value="gte">&gt;= (at least)</option>
                <option value="eq">= (equals)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="alert-rule-threshold" className="text-sm font-medium text-foreground">
                Threshold
              </label>
              <input
                id="alert-rule-threshold"
                type="text"
                inputMode="decimal"
                value={threshold}
                onChange={(event) => setThreshold(event.target.value)}
                disabled={submitting}
                className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm tabular-nums text-foreground"
              />
              {fieldErrors.threshold && (
                <p className="text-xs text-danger-fg">{fieldErrors.threshold}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="alert-rule-window" className="text-sm font-medium text-foreground">
                Window (minutes)
              </label>
              <input
                id="alert-rule-window"
                type="number"
                min={1}
                max={43200}
                value={windowMinutes}
                onChange={(event) => setWindowMinutes(event.target.value)}
                disabled={submitting}
                className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm tabular-nums text-foreground"
              />
              {fieldErrors.window_minutes && (
                <p className="text-xs text-danger-fg">{fieldErrors.window_minutes}</p>
              )}
            </div>
          </div>

          <p className="text-xs text-muted-foreground">{METRIC_THRESHOLD_HINTS[metric]}</p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="alert-rule-provider" className="text-sm font-medium text-foreground">
                Scope provider (optional)
              </label>
              <input
                id="alert-rule-provider"
                type="text"
                value={scopeProvider}
                onChange={(event) => setScopeProvider(event.target.value)}
                placeholder="All providers"
                disabled={submitting}
                className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
              />
              {fieldErrors.scope_provider && (
                <p className="text-xs text-danger-fg">{fieldErrors.scope_provider}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="alert-rule-model" className="text-sm font-medium text-foreground">
                Scope model (optional)
              </label>
              <input
                id="alert-rule-model"
                type="text"
                value={scopeModel}
                onChange={(event) => setScopeModel(event.target.value)}
                placeholder="All models"
                disabled={submitting}
                className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
              />
              {fieldErrors.scope_model && (
                <p className="text-xs text-danger-fg">{fieldErrors.scope_model}</p>
              )}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={isEnabled}
              onChange={(event) => setIsEnabled(event.target.checked)}
              disabled={submitting}
              className="size-4 rounded border-border"
            />
            <span>Rule enabled for evaluation</span>
          </label>

          {formError && (
            <p className="text-sm text-danger-fg" role="alert">
              {formError}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving..." : isEdit ? "Save changes" : "Create rule"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
