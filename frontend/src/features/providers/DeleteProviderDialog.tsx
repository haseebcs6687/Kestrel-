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
import type { ProviderConnectionRead } from "@/lib/types";

interface DeleteProviderDialogProps {
  target: ProviderConnectionRead | null;
  deleting: boolean;
  errorMessage: string | null;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function DeleteProviderDialog({
  target,
  deleting,
  errorMessage,
  onCancel,
  onConfirm,
}: DeleteProviderDialogProps) {
  return (
    <AlertDialog
      open={target !== null}
      onOpenChange={(next) => (!next && !deleting ? onCancel() : undefined)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete provider connection</AlertDialogTitle>
          <AlertDialogDescription>
            {target
              ? `Delete "${target.name}"? This removes the encrypted credential and all recorded health check history for this connection.`
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {errorMessage && (
          <p className="text-sm text-danger-fg" role="alert">
            {errorMessage}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting} onClick={onCancel}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={deleting}
            onClick={(event) => {
              event.preventDefault();
              void onConfirm();
            }}
          >
            {deleting ? "Deleting..." : "Delete provider"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
