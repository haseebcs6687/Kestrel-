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
import type { AlertRuleRead } from "@/lib/types";

interface DeleteAlertRuleDialogProps {
  target: AlertRuleRead | null;
  deleting: boolean;
  errorMessage: string | null;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function DeleteAlertRuleDialog({
  target,
  deleting,
  errorMessage,
  onCancel,
  onConfirm,
}: DeleteAlertRuleDialogProps) {
  return (
    <AlertDialog
      open={target !== null}
      onOpenChange={(next) => (!next && !deleting ? onCancel() : undefined)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete alert rule</AlertDialogTitle>
          <AlertDialogDescription>
            {target
              ? `Delete "${target.name}"? This also deletes recorded alert incidents associated with this rule.`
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
            {deleting ? "Deleting..." : "Delete rule"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
