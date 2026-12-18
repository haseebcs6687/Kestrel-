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
import type { CreateUserRequest } from "@/lib/types";
import { validatePasswordMin12, validateUserEmail } from "@/lib/validation/setupForms";

interface CreateUserDialogProps {
  open: boolean;
  submitting: boolean;
  onOpenChange: (next: boolean) => void;
  onCreate: (payload: CreateUserRequest) => Promise<void>;
}

export function CreateUserDialog({
  open,
  submitting,
  onOpenChange,
  onCreate,
}: CreateUserDialogProps) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "viewer">("viewer");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    setEmail("");
    setRole("viewer");
    setPassword("");
    setShowPassword(false);
    setFormError(null);
    setFieldErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const nextFieldErrors: Record<string, string> = {};
    const emailResult = validateUserEmail(email);
    if (!emailResult.ok) nextFieldErrors.email = emailResult.error;

    const passwordResult = validatePasswordMin12(password, "Password");
    if (!passwordResult.ok) nextFieldErrors.password = passwordResult.error;

    if (Object.keys(nextFieldErrors).length > 0 || !emailResult.ok || !passwordResult.ok) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    const submittedPassword = passwordResult.value;
    setPassword("");
    setShowPassword(false);

    try {
      await onCreate({
        email: emailResult.value,
        password: submittedPassword,
        role,
      });
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors(err.fieldErrors);
      }
      setFormError(getSafeDashboardErrorMessage(err));
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!submitting ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create workspace user</DialogTitle>
          <DialogDescription>
            Provision a user account directly in this workspace with an initial password (minimum 12
            characters).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="create-user-email" className="text-sm font-medium text-foreground">
              Email address
            </label>
            <input
              id="create-user-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="teammate@company.com"
              disabled={submitting}
              className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
            />
            {fieldErrors.email && <p className="text-xs text-danger-fg">{fieldErrors.email}</p>}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="create-user-role" className="text-sm font-medium text-foreground">
              Role
            </label>
            <select
              id="create-user-role"
              value={role}
              onChange={(event) => setRole(event.target.value as "admin" | "viewer")}
              disabled={submitting}
              className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
            >
              <option value="viewer">Viewer</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="create-user-password" className="text-sm font-medium text-foreground">
              Temporary password
            </label>
            <div className="relative">
              <input
                id="create-user-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
                className="w-full rounded-md border border-border bg-card px-3 py-2 pr-10 text-sm text-foreground"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide temporary password" : "Show temporary password"}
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
            {fieldErrors.password && (
              <p className="text-xs text-danger-fg">{fieldErrors.password}</p>
            )}
          </div>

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
              {submitting ? "Creating..." : "Create user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
