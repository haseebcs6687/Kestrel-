import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Moon, Sun } from "lucide-react";
import { useOptionalAuth } from "@/app/auth";
import { useTheme } from "@/app/theme";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { changePasswordRequest } from "@/lib/api";
import { ApiError } from "@/lib/api/errors";
import { formatUtcDateTime } from "@/lib/format";
import { validatePasswordMin12 } from "@/lib/validation/setupForms";

export function SettingsPage() {
  useDocumentTitle("Settings · Kestrel");
  const auth = useOptionalAuth();
  const { theme, setTheme } = useTheme();

  const user = auth?.user ?? null;
  const workspace = auth?.workspace ?? null;

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSuccessMessage(null);

    const nextFieldErrors: Record<string, string> = {};
    if (currentPassword.length === 0) {
      nextFieldErrors.current_password = "Current password is required.";
    }
    const newPassResult = validatePasswordMin12(newPassword, "New password");
    if (!newPassResult.ok) {
      nextFieldErrors.new_password = newPassResult.error;
    } else if (newPassResult.value === currentPassword) {
      nextFieldErrors.new_password = "New password must be different from current password.";
    }
    if (confirmPassword !== newPassword) {
      nextFieldErrors.confirm_password = "Passwords do not match.";
    }

    if (Object.keys(nextFieldErrors).length > 0 || !newPassResult.ok) {
      setFieldErrors(nextFieldErrors);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowPasswords(false);
      return;
    }

    const submittedCurrent = currentPassword;
    const submittedNew = newPassResult.value;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowPasswords(false);
    setSubmitting(true);

    try {
      await changePasswordRequest({
        current_password: submittedCurrent,
        new_password: submittedNew,
      });
      setSuccessMessage(
        "Password updated and active refresh sessions were revoked. Sign in again if prompted.",
      );
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors(err.fieldErrors);
      }
      setFormError(getSafeDashboardErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Settings" }]}
        title="Settings"
        description="Inspect your account and workspace profile, change your password, and set UI appearance."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Account & workspace</CardTitle>
            <CardDescription>
              Read-only identity and tenant metadata from your current session.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4 border-b border-border pb-2">
              <span className="text-muted-foreground">Email</span>
              <span className="font-medium text-heading break-words [overflow-wrap:anywhere]">
                {user?.email ?? "—"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-border pb-2">
              <span className="text-muted-foreground">Role</span>
              {user ? (
                <Badge variant={user.role === "admin" ? "info" : "neutral"}>
                  {user.role === "admin" ? "Admin" : "Viewer"}
                </Badge>
              ) : (
                <span>—</span>
              )}
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-border pb-2">
              <span className="text-muted-foreground">Workspace</span>
              <span className="font-medium text-heading">{workspace?.name ?? "—"}</span>
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-border pb-2">
              <span className="text-muted-foreground">Workspace slug</span>
              <code className="font-mono text-xs text-foreground">{workspace?.slug ?? "—"}</code>
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-border pb-2">
              <span className="text-muted-foreground">Workspace ID</span>
              <code className="font-mono text-xs text-muted-foreground">
                {workspace?.id ?? user?.workspace_id ?? "—"}
              </code>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">Member since (UTC)</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {user?.created_at ? formatUtcDateTime(user.created_at) : "—"}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Appearance</CardTitle>
            <CardDescription>
              Choose light or dark theme preference saved locally for this browser.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Theme mode">
              <Button
                type="button"
                variant={theme === "light" ? "default" : "outline"}
                aria-pressed={theme === "light"}
                onClick={() => setTheme("light")}
              >
                <Sun className="size-4" aria-hidden="true" />
                Light
              </Button>
              <Button
                type="button"
                variant={theme === "dark" ? "default" : "outline"}
                aria-pressed={theme === "dark"}
                onClick={() => setTheme("dark")}
              >
                <Moon className="size-4" aria-hidden="true" />
                Dark
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Active theme: <span className="font-medium text-foreground">{theme}</span>
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
          <CardDescription>
            Updating your password revokes all active refresh sessions across devices.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleChangePassword} className="max-w-md space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="settings-current-password"
                className="text-sm font-medium text-foreground"
              >
                Current password
              </label>
              <div className="relative">
                <input
                  id="settings-current-password"
                  type={showPasswords ? "text" : "password"}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  disabled={submitting}
                  className="w-full rounded-md border border-border bg-card px-3 py-2 pr-10 text-sm text-foreground"
                />
                <button
                  type="button"
                  aria-label={showPasswords ? "Hide passwords" : "Show passwords"}
                  onClick={() => setShowPasswords((prev) => !prev)}
                  className="absolute inset-y-0 right-2 flex items-center text-muted-foreground hover:text-foreground"
                >
                  {showPasswords ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {fieldErrors.current_password && (
                <p className="text-xs text-danger-fg">{fieldErrors.current_password}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-new-password"
                className="text-sm font-medium text-foreground"
              >
                New password
              </label>
              <input
                id="settings-new-password"
                type={showPasswords ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={submitting}
                className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
              />
              {fieldErrors.new_password && (
                <p className="text-xs text-danger-fg">{fieldErrors.new_password}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-confirm-password"
                className="text-sm font-medium text-foreground"
              >
                Confirm new password
              </label>
              <input
                id="settings-confirm-password"
                type={showPasswords ? "text" : "password"}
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

            {successMessage && (
              <p
                role="status"
                aria-live="polite"
                className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground"
              >
                {successMessage}
              </p>
            )}

            <Button type="submit" disabled={submitting}>
              {submitting ? "Updating password..." : "Update password"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
