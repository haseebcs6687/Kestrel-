import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { ApiKeyRead } from "@/lib/types";

interface RevokeApiKeyDialogProps {
  target: ApiKeyRead | null;
  revoking: boolean;
  errorMessage: string | null;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function RevokeApiKeyDialog({
  target,
  revoking,
  errorMessage,
  onCancel,
  onConfirm,
}: RevokeApiKeyDialogProps) {
  return (
    <AlertDialog
      open={target !== null}
      onOpenChange={(next) => (!next && !revoking ? onCancel() : undefined)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Revoke API key</AlertDialogTitle>
          <AlertDialogDescription>
            {target
              ? `Revoke "${target.name}" (${target.key_prefix}...)? Any services ingesting telemetry with this key will receive HTTP 401 immediately.`
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {errorMessage && (
          <p className="text-sm text-danger-fg" role="alert">
            {errorMessage}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={revoking} onClick={onCancel}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={revoking}
            onClick={(event) => {
              event.preventDefault();
              void onConfirm();
            }}
          >
            {revoking ? "Revoking..." : "Revoke key"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
