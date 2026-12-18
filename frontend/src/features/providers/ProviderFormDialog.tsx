import { useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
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
import { formatProviderTypeLabel } from "@/features/providers/ProviderStatusBadge";
import { ApiError } from "@/lib/api/errors";
import type {
  CreateProviderRequest,
  ProviderConnectionRead,
  ProviderType,
  UpdateProviderRequest,
} from "@/lib/types";
import {
  validateOptionalModelName,
  validateProviderBaseUrl,
  validateProviderConnectionName,
} from "@/lib/validation/setupForms";

const DEFAULT_BASE_URL_BY_TYPE: Record<ProviderType, string> = {
  openai_compatible: "",
  gemini: "https://generativelanguage.googleapis.com",
  ollama: "http://127.0.0.1:11434",
};

interface ProviderFormDialogProps {
  open: boolean;
  target: ProviderConnectionRead | null;
  submitting: boolean;
  onOpenChange: (next: boolean) => void;
  onCreate: (payload: CreateProviderRequest) => Promise<void>;
  onUpdate: (providerId: string, payload: UpdateProviderRequest) => Promise<void>;
}

export function ProviderFormDialog({
  open,
  target,
  submitting,
  onOpenChange,
  onCreate,
  onUpdate,
}: ProviderFormDialogProps) {
  const isEdit = target !== null;

  const [name, setName] = useState("");
  const [providerType, setProviderType] = useState<ProviderType>("openai_compatible");
  const [baseUrl, setBaseUrl] = useState("");
  const [defaultModel, setDefaultModel] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [clearApiKey, setClearApiKey] = useState(false);
  const [isEnabled, setIsEnabled] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function resetFields(nextTarget: ProviderConnectionRead | null) {
    setName(nextTarget?.name ?? "");
    const nextType = nextTarget?.provider_type ?? "openai_compatible";
    setProviderType(nextType);
    setBaseUrl(nextTarget?.base_url ?? DEFAULT_BASE_URL_BY_TYPE[nextType]);
    setDefaultModel(nextTarget?.default_model ?? "");
    // Plaintext secret is never populated from server and always cleared cleanly.
    setApiKeyInput("");
    setShowKey(false);
    setClearApiKey(false);
    setIsEnabled(nextTarget?.is_enabled ?? true);
    setFormError(null);
    setFieldErrors({});
  }

  // Sync local form state when opening cleanly via an open transition wrapper.
  const [lastSyncKey, setLastSyncKey] = useState<string>("closed");
  const currentSyncKey = open ? (target ? `edit:${target.id}` : "create") : "closed";
  if (currentSyncKey !== lastSyncKey) {
    setLastSyncKey(currentSyncKey);
    if (open) {
      resetFields(target);
    } else {
      setApiKeyInput("");
      setShowKey(false);
    }
  }

  function handleProviderTypeChange(nextType: ProviderType) {
    setProviderType(nextType);
    setBaseUrl(DEFAULT_BASE_URL_BY_TYPE[nextType]);
    setFieldErrors((prev) => ({ ...prev, base_url: "" }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const nextFieldErrors: Record<string, string> = {};
    const nameCheck = validateProviderConnectionName(name);
    if (!nameCheck.ok) nextFieldErrors.name = nameCheck.error;

    const effectiveType = target ? target.provider_type : providerType;
    const urlCheck = validateProviderBaseUrl(baseUrl, effectiveType === "openai_compatible");
    if (!urlCheck.ok) nextFieldErrors.base_url = urlCheck.error;

    const modelCheck = validateOptionalModelName(defaultModel);
    if (!modelCheck.ok) nextFieldErrors.default_model = modelCheck.error;

    if (!nameCheck.ok || !urlCheck.ok || !modelCheck.ok) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    const trimmedKey = apiKeyInput.trim();
    // Immediately wipe sensitive input from component state before/after submission.
    setApiKeyInput("");
    setShowKey(false);

    try {
      if (isEdit && target) {
        const updatePayload: UpdateProviderRequest = {
          name: nameCheck.value,
          base_url: urlCheck.value,
          default_model: modelCheck.value,
          is_enabled: isEnabled,
        };
        if (clearApiKey) {
          updatePayload.clear_api_key = true;
        } else if (trimmedKey.length > 0) {
          updatePayload.api_key = trimmedKey;
        }
        await onUpdate(target.id, updatePayload);
      } else {
        const createPayload: CreateProviderRequest = {
          name: nameCheck.value,
          provider_type: providerType,
          base_url: urlCheck.value,
          default_model: modelCheck.value,
          is_enabled: isEnabled,
        };
        if (trimmedKey.length > 0) {
          createPayload.api_key = trimmedKey;
        }
        await onCreate(createPayload);
      }
      resetFields(null);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors(err.fieldErrors);
      }
      setFormError(getSafeDashboardErrorMessage(err));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) {
          if (!next) {
            setApiKeyInput("");
            setShowKey(false);
          }
          onOpenChange(next);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Edit provider connection" : "Add provider connection"}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? `Update settings or rotate credentials for ${formatProviderTypeLabel(target.provider_type)}.`
              : "Configure an upstream LLM provider endpoint for automated health checks."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="rounded-md border border-danger/40 bg-danger-bg px-3 py-2 text-xs font-medium text-danger-fg"
            >
              {formError}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="provider-name-input" className="block text-xs font-medium text-heading">
              Connection name
            </label>
            <input
              id="provider-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Groq Production"
              aria-invalid={Boolean(fieldErrors.name)}
              className="h-9 w-full rounded-sm border border-border bg-card px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {fieldErrors.name && (
              <p className="text-xs text-danger-fg" role="alert">
                {fieldErrors.name}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="provider-type-select"
              className="block text-xs font-medium text-heading"
            >
              Provider type
            </label>
            <select
              id="provider-type-select"
              value={providerType}
              disabled={isEdit}
              onChange={(e) => handleProviderTypeChange(e.target.value as ProviderType)}
              className="h-9 w-full rounded-sm border border-border bg-card px-2.5 text-sm text-foreground disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="openai_compatible">OpenAI-compatible</option>
              <option value="gemini">Google Gemini</option>
              <option value="ollama">Ollama</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="provider-baseurl-input"
              className="block text-xs font-medium text-heading"
            >
              Base URL
            </label>
            <input
              id="provider-baseurl-input"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
              aria-invalid={Boolean(fieldErrors.base_url)}
              className="h-9 w-full rounded-sm border border-border bg-card px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {fieldErrors.base_url && (
              <p className="text-xs text-danger-fg" role="alert">
                {fieldErrors.base_url}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="provider-model-input"
              className="block text-xs font-medium text-heading"
            >
              Default model (optional)
            </label>
            <input
              id="provider-model-input"
              type="text"
              value={defaultModel}
              onChange={(e) => setDefaultModel(e.target.value)}
              placeholder="e.g. gpt-4o-mini or llama3.2"
              aria-invalid={Boolean(fieldErrors.default_model)}
              className="h-9 w-full rounded-sm border border-border bg-card px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {fieldErrors.default_model && (
              <p className="text-xs text-danger-fg" role="alert">
                {fieldErrors.default_model}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="provider-apikey-input"
              className="block text-xs font-medium text-heading"
            >
              {isEdit ? "Rotate API key (optional)" : "API key (optional for Ollama)"}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="provider-apikey-input"
                type={showKey ? "text" : "password"}
                value={apiKeyInput}
                disabled={clearApiKey}
                onChange={(e) => setApiKeyInput(e.target.value)}
                autoComplete="off"
                placeholder={
                  isEdit
                    ? target.has_api_key
                      ? "Leave blank to keep stored key"
                      : "Enter API key to store"
                    : "Encrypted at rest via Fernet"
                }
                className="h-9 w-full rounded-sm border border-border bg-card px-2.5 text-sm text-foreground disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label={showKey ? "Hide API key" : "Show API key"}
                aria-pressed={showKey}
                disabled={clearApiKey}
                onClick={() => setShowKey((prev) => !prev)}
              >
                {showKey ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Keys are encrypted server-side and never displayed again after submission.
            </p>
          </div>

          {isEdit && target.has_api_key && (
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={clearApiKey}
                onChange={(e) => {
                  setClearApiKey(e.target.checked);
                  if (e.target.checked) setApiKeyInput("");
                }}
              />
              <span>Clear stored API key</span>
            </label>
          )}

          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
            />
            <span>Enable automated background health checks</span>
          </label>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => {
                setApiKeyInput("");
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving..." : isEdit ? "Save changes" : "Create provider"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
