import { useRef, useState } from "react";
import { Check, Copy, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ApiKeyCreatedResponse } from "@/lib/types";

interface RevealApiKeyDialogProps {
  createdKey: ApiKeyCreatedResponse | null;
  onClose: () => void;
}

export function RevealApiKeyDialog({ createdKey, onClose }: RevealApiKeyDialogProps) {
  const [copied, setCopied] = useState(false);
  const [copyStatusMessage, setCopyStatusMessage] = useState("");
  const keyTextRef = useRef<HTMLInputElement>(null);

  function handleClose() {
    setCopied(false);
    setCopyStatusMessage("");
    onClose();
  }

  async function handleCopy() {
    if (!createdKey) return;
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(createdKey.key);
      setCopied(true);
      setCopyStatusMessage("API key copied to clipboard.");
    } catch {
      setCopied(false);
      setCopyStatusMessage("Clipboard unavailable — select and copy the key manually.");
      keyTextRef.current?.focus();
      keyTextRef.current?.select();
    }
  }

  return (
    <Dialog open={createdKey !== null} onOpenChange={(next) => (!next ? handleClose() : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Save your new API key</DialogTitle>
          <DialogDescription>
            {createdKey
              ? `Key "${createdKey.name}" was created. Copy this secret now — it will not be shown again once you close this dialog.`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {createdKey && (
          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-bg px-3 py-2.5 text-xs text-warning-fg">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                Store this secret in your environment or secrets manager now. Closing this window
                clears it from memory permanently.
              </span>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="revealed-api-key-value" className="sr-only">
                Plaintext API key
              </label>
              <input
                ref={keyTextRef}
                id="revealed-api-key-value"
                data-testid="revealed-api-key"
                type="text"
                readOnly
                value={createdKey.key}
                onFocus={(e) => e.currentTarget.select()}
                className="h-9 flex-1 rounded-md border border-border bg-muted px-3 font-mono text-xs text-heading outline-none focus:ring-2 focus:ring-ring/40"
              />
              <Button type="button" variant="secondary" size="md" onClick={() => void handleCopy()}>
                {copied ? (
                  <>
                    <Check className="size-4" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-4" aria-hidden="true" />
                    <span>Copy key</span>
                  </>
                )}
              </Button>
            </div>

            <p className="min-h-4 text-xs text-muted-foreground" role="status" aria-live="polite">
              {copyStatusMessage}
            </p>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="primary" onClick={handleClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
