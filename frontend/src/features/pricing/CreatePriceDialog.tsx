import { useRef, useState, type FormEvent } from "react";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, SAFE_SERVER_ERROR_MESSAGE } from "@/lib/api";
import {
  utcTodayIso,
  validateEffectiveFromDate,
  validateModelName,
  validateProvider,
  validateSourceUrl,
  validateUsdPer1m,
} from "@/lib/validation/setupForms";
import type { CreatePriceRequest } from "@/lib/types";

interface CreatePriceDialogProps {
  open: boolean;
  initialProvider?: string;
  initialModel?: string;
  submitting: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: CreatePriceRequest) => Promise<void>;
}

type FieldName =
  "provider" | "model" | "input_per_1m_usd" | "output_per_1m_usd" | "source_url" | "effective_from";

interface CreatePriceFormBodyProps {
  initialProvider: string;
  initialModel: string;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (payload: CreatePriceRequest) => Promise<void>;
  providerRef: React.RefObject<HTMLInputElement | null>;
}

function CreatePriceFormBody({
  initialProvider,
  initialModel,
  submitting,
  onCancel,
  onSubmit,
  providerRef,
}: CreatePriceFormBodyProps) {
  const [provider, setProvider] = useState(initialProvider);
  const [model, setModel] = useState(initialModel);
  const [inputUsd, setInputUsd] = useState("");
  const [outputUsd, setOutputUsd] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(() => utcTodayIso());
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);

  function clearFieldError(field: FieldName) {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);
    const errors: Partial<Record<FieldName, string>> = {};

    const pRes = validateProvider(provider);
    if (!pRes.ok) errors.provider = pRes.error;

    const mRes = validateModelName(model);
    if (!mRes.ok) errors.model = mRes.error;

    const inRes = validateUsdPer1m(inputUsd, "Input rate");
    if (!inRes.ok) errors.input_per_1m_usd = inRes.error;

    const outRes = validateUsdPer1m(outputUsd, "Output rate");
    if (!outRes.ok) errors.output_per_1m_usd = outRes.error;

    const urlRes = validateSourceUrl(sourceUrl);
    if (!urlRes.ok) errors.source_url = urlRes.error;

    const dateRes = validateEffectiveFromDate(effectiveFrom);
    if (!dateRes.ok) errors.effective_from = dateRes.error;

    if (!pRes.ok || !mRes.ok || !inRes.ok || !outRes.ok || !urlRes.ok || !dateRes.ok) {
      setFieldErrors(errors);
      setFormError("Please fix the highlighted fields and try again.");
      return;
    }

    setFieldErrors({});
    try {
      await onSubmit({
        provider: pRes.value,
        model: mRes.value,
        input_per_1m_usd: inRes.value,
        output_per_1m_usd: outRes.value,
        source_url: urlRes.value,
        effective_from: dateRes.value,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setFormError("A price for this model and effective date already exists.");
          return;
        }
        if (err.status === 422 && Object.keys(err.fieldErrors).length > 0) {
          setFieldErrors(err.fieldErrors as Partial<Record<FieldName, string>>);
        }
        setFormError(err.message);
      } else {
        setFormError(SAFE_SERVER_ERROR_MESSAGE);
      }
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
      {formError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-danger/40 bg-danger-bg px-3 py-2.5 text-sm text-danger-fg"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="price-provider" className="mb-1.5 block text-sm font-medium text-heading">
            Provider
          </label>
          <input
            ref={providerRef}
            id="price-provider"
            name="provider"
            type="text"
            value={provider}
            onChange={(e) => {
              setProvider(e.target.value);
              clearFieldError("provider");
            }}
            placeholder="e.g. openai"
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.provider)}
            aria-describedby={fieldErrors.provider ? "price-provider-err" : undefined}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60"
          />
          {fieldErrors.provider && (
            <p id="price-provider-err" className="mt-1 text-xs text-danger-fg" role="alert">
              {fieldErrors.provider}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="price-model" className="mb-1.5 block text-sm font-medium text-heading">
            Model
          </label>
          <input
            id="price-model"
            name="model"
            type="text"
            value={model}
            onChange={(e) => {
              setModel(e.target.value);
              clearFieldError("model");
            }}
            placeholder="e.g. gpt-4o-mini"
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.model)}
            aria-describedby={fieldErrors.model ? "price-model-err" : undefined}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60"
          />
          {fieldErrors.model && (
            <p id="price-model-err" className="mt-1 text-xs text-danger-fg" role="alert">
              {fieldErrors.model}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="price-input-usd"
            className="mb-1.5 block text-sm font-medium text-heading"
          >
            Input USD / 1M tokens
          </label>
          <input
            id="price-input-usd"
            name="input_per_1m_usd"
            type="text"
            inputMode="decimal"
            value={inputUsd}
            onChange={(e) => {
              setInputUsd(e.target.value);
              clearFieldError("input_per_1m_usd");
            }}
            placeholder="0.15"
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.input_per_1m_usd)}
            aria-describedby={fieldErrors.input_per_1m_usd ? "price-input-usd-err" : undefined}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm tabular-nums text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60"
          />
          {fieldErrors.input_per_1m_usd && (
            <p id="price-input-usd-err" className="mt-1 text-xs text-danger-fg" role="alert">
              {fieldErrors.input_per_1m_usd}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="price-output-usd"
            className="mb-1.5 block text-sm font-medium text-heading"
          >
            Output USD / 1M tokens
          </label>
          <input
            id="price-output-usd"
            name="output_per_1m_usd"
            type="text"
            inputMode="decimal"
            value={outputUsd}
            onChange={(e) => {
              setOutputUsd(e.target.value);
              clearFieldError("output_per_1m_usd");
            }}
            placeholder="0.60"
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.output_per_1m_usd)}
            aria-describedby={fieldErrors.output_per_1m_usd ? "price-output-usd-err" : undefined}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm tabular-nums text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60"
          />
          {fieldErrors.output_per_1m_usd && (
            <p id="price-output-usd-err" className="mt-1 text-xs text-danger-fg" role="alert">
              {fieldErrors.output_per_1m_usd}
            </p>
          )}
        </div>
      </div>

      <div>
        <label htmlFor="price-source-url" className="mb-1.5 block text-sm font-medium text-heading">
          Source URL
        </label>
        <input
          id="price-source-url"
          name="source_url"
          type="url"
          value={sourceUrl}
          onChange={(e) => {
            setSourceUrl(e.target.value);
            clearFieldError("source_url");
          }}
          placeholder="https://example.com/pricing"
          disabled={submitting}
          aria-invalid={Boolean(fieldErrors.source_url)}
          aria-describedby={fieldErrors.source_url ? "price-source-url-err" : undefined}
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60"
        />
        {fieldErrors.source_url && (
          <p id="price-source-url-err" className="mt-1 text-xs text-danger-fg" role="alert">
            {fieldErrors.source_url}
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor="price-effective-from"
          className="mb-1.5 block text-sm font-medium text-heading"
        >
          Effective from (UTC)
        </label>
        <input
          id="price-effective-from"
          name="effective_from"
          type="date"
          value={effectiveFrom}
          onChange={(e) => {
            setEffectiveFrom(e.target.value);
            clearFieldError("effective_from");
          }}
          disabled={submitting}
          aria-invalid={Boolean(fieldErrors.effective_from)}
          aria-describedby={fieldErrors.effective_from ? "price-effective-err" : undefined}
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60"
        />
        {fieldErrors.effective_from && (
          <p id="price-effective-err" className="mt-1 text-xs text-danger-fg" role="alert">
            {fieldErrors.effective_from}
          </p>
        )}
      </div>

      <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
        Pricing rules are immutable once saved. To adjust rates later, add a new rule with a later
        effective date.
      </p>

      <DialogFooter>
        <Button type="button" variant="outline" disabled={submitting} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={submitting}>
          {submitting ? "Saving..." : "Save price"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function CreatePriceDialog({
  open,
  initialProvider = "",
  initialModel = "",
  submitting,
  onOpenChange,
  onSubmit,
}: CreatePriceDialogProps) {
  const providerRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => (!submitting ? onOpenChange(next) : undefined)}>
      <DialogContent
        className="sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          providerRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Add model price</DialogTitle>
          <DialogDescription>
            Configure exact per-1M token USD list rates for incoming ingestion cost calculation.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <CreatePriceFormBody
            initialProvider={initialProvider}
            initialModel={initialModel}
            submitting={submitting}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
            providerRef={providerRef}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
