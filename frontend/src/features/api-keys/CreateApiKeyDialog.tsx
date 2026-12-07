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
import { validateApiKeyName } from "@/lib/validation/setupForms";

interface CreateApiKeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  submitting: boolean;
  onCreate: (name: string) => Promise<void>;
}

const MAX_KEY_NAME_LEN = 120;

interface CreateApiKeyFormBodyProps {
  submitting: boolean;
  onCancel: () => void;
  onCreate: (name: string) => Promise<void>;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

function CreateApiKeyFormBody({
  submitting,
  onCancel,
  onCreate,
  inputRef,
}: CreateApiKeyFormBodyProps) {
  const [name, setName] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setFieldError(null);
    setFormError(null);

    const validated = validateApiKeyName(name);
    if (!validated.ok) {
      setFieldError(validated.error);
      inputRef.current?.focus();
      return;
    }

    try {
      await onCreate(validated.value);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setFormError(
            "Maximum of 20 active API keys reached. Revoke an unused key before creating another.",
          );
          return;
        }
        if (err.status === 422 && err.fieldErrors.name) {
          setFieldError(err.fieldErrors.name);
          setFormError(err.message);
          return;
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

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label htmlFor="api-key-name-input" className="text-sm font-medium text-heading">
            Key name
          </label>
          <span
            className="text-xs text-muted-foreground tabular-nums"
            data-testid="api-key-name-counter"
          >
            {name.length} / {MAX_KEY_NAME_LEN}
          </span>
        </div>
        <input
          ref={inputRef}
          id="api-key-name-input"
          name="name"
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (fieldError) setFieldError(null);
          }}
          placeholder="e.g. production-gateway"
          autoComplete="off"
          maxLength={140}
          disabled={submitting}
          aria-invalid={Boolean(fieldError)}
          aria-describedby={fieldError ? "api-key-name-error" : "api-key-name-hint"}
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60"
        />
        {fieldError ? (
          <p id="api-key-name-error" className="mt-1.5 text-xs text-danger-fg" role="alert">
            {fieldError}
          </p>
        ) : (
          <p id="api-key-name-hint" className="mt-1.5 text-xs text-muted-foreground">
            1 to 120 characters. Choose a name that identifies the sending app or service.
          </p>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" disabled={submitting} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={submitting}>
          {submitting ? "Creating..." : "Create key"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function CreateApiKeyDialog({
  open,
  onOpenChange,
  submitting,
  onCreate,
}: CreateApiKeyDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => (!submitting ? onOpenChange(next) : undefined)}>
      <DialogContent
        className="sm:max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Create API key</DialogTitle>
          <DialogDescription>
            Issue a workspace-scoped key for telemetry ingestion. The full secret is shown once
            after creation.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <CreateApiKeyFormBody
            submitting={submitting}
            onCancel={() => onOpenChange(false)}
            onCreate={onCreate}
            inputRef={inputRef}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
