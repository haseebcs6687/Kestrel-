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
import { ApiError } from "@/lib/api/errors";
import type { UserRead } from "@/lib/types";
import { validatePasswordMin12 } from "@/lib/validation/setupForms";

interface ResetPasswordDialogProps {
  target: UserRead | null;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (userId: string, newPassword: string) => Promise<void>;
}

export function ResetPasswordDialog({
  target,
  submitting,
  onCancel,
  onConfirm,
}: ResetPasswordDialogProps) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [lastSyncKey, setLastSyncKey] = useState<string>("closed");
  const currentSyncKey = target ? `reset:${target.id}` : "closed";
  if (currentSyncKey !== lastSyncKey) {
    setLastSyncKey(currentSyncKey);
    setNewPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setFormError(null);
    setFieldErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target) return;
    setFormError(null);
    setFieldErrors({});

    const nextFieldErrors: Record<string, string> = {};
    const passResult = validatePasswordMin12(newPassword, "New password");
    if (!passResult.ok) nextFieldErrors.new_password = passResult.error;
    if (confirmPassword !== newPassword) {
      nextFieldErrors.confirm_password = "Passwords do not match.";
    }

    if (Object.keys(nextFieldErrors).length > 0 || !passResult.ok) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    const submittedPassword = passResult.value;
    setNewPassword("");
    setConfirmPassword("");
    setShowPassword(false);

    try {
      await onConfirm(target.id, submittedPassword);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors(err.fieldErrors);
      }
      setFormError(getSafeDashboardErrorMessage(err));
    }
  }

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(next) => (!next && !submitting ? onCancel() : undefined)}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset user password</DialogTitle>
          <DialogDescription>
            {target
              ? `Set a new password for ${target.email} and revoke all active sessions for that account.`
              : ""}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="reset-user-new-password"
              className="text-sm font-medium text-foreground"
            >
              New password
            </label>
            <div className="relative">
              <input
                id="reset-user-new-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={submitting}
                className="w-full rounded-md border border-border bg-card px-3 py-2 pr-10 text-sm text-foreground"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide new password" : "Show new password"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-2 flex items-center text-muted-foreground hover:text-foreground"
              >
                {showPassword ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {fieldErrors.new_password && (
              <p className="text-xs text-danger-fg">{fieldErrors.new_password}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="reset-user-confirm-password"
              className="text-sm font-medium text-foreground"
            >
              Confirm new password
            </label>
            <input
              id="reset-user-confirm-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              disabled={submitting}
              className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
            />
            {fieldErrors.confirm_password && (
              <p className="text-xs text-danger-fg">{fieldErrors.confirm_password}</p>
            )}
          </div>

          {formError && (
            <p className="text-sm text-danger-fg" role="alert">
              {formError}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Updating..." : "Reset password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
