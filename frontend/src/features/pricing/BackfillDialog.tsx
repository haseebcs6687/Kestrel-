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

interface BackfillDialogProps {
  open: boolean;
  running: boolean;
  errorMessage: string | null;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function BackfillDialog({
  open,
  running,
  errorMessage,
  onCancel,
  onConfirm,
}: BackfillDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => (!next && !running ? onCancel() : undefined)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Backfill unpriced events</AlertDialogTitle>
          <AlertDialogDescription>
            Apply matching pricing rules to unpriced historical events (up to 50,000 events per
            run). Events that already have list-price cost snapshots are left unchanged.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {errorMessage && (
          <p className="text-sm text-danger-fg" role="alert">
            {errorMessage}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={running} onClick={onCancel}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="primary"
            disabled={running}
            onClick={(event) => {
              event.preventDefault();
              void onConfirm();
            }}
          >
            {running ? "Running backfill..." : "Run backfill"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
