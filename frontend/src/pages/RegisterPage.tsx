import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "@/app/auth";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";

export function RegisterPage() {
  useDocumentTitle("Create account · Kestrel");
  const { register } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [errorCount, setErrorCount] = useState(0);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const errorAlertRef = useRef<HTMLDivElement>(null);
  const isSubmittingRef = useRef(false);

  const livePasswordInvalid =
    password.length > 0 && (password.length < 12 || password.length > 128);
  const showPasswordHelperAsError = Boolean(passwordError) || livePasswordInvalid;

  useEffect(() => {
    if (formError) {
      errorAlertRef.current?.focus();
    }
  }, [formError, errorCount]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmittingRef.current) return;

    const trimmedEmail = email.trim();
    const trimmedWorkspace = workspaceName.trim();

    setFormError(null);
    setEmailError(null);
    setPasswordError(null);
    setWorkspaceError(null);

    let hasClientError = false;
    if (!trimmedEmail || !trimmedEmail.includes("@") || trimmedEmail.length > 320) {
      setEmailError("Enter a valid email address.");
      hasClientError = true;
    }
    if (password.length < 12 || password.length > 128) {
      setPasswordError("Password must be 12–128 characters.");
      hasClientError = true;
    }
    if (trimmedWorkspace.length < 2 || trimmedWorkspace.length > 120) {
      setWorkspaceError("Workspace name must be 2–120 characters.");
      hasClientError = true;
    }

    if (hasClientError) {
      setFormError("Please fix the highlighted fields before continuing.");
      setErrorCount((n) => n + 1);
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);

    try {
      const outcome = await register(trimmedEmail, password, trimmedWorkspace);
      if (outcome.autoLoggedIn) {
        navigate("/dashboard", { replace: true });
      } else {
        navigate("/login", {
          replace: true,
          state: { notice: "Account created. Please sign in." },
        });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fieldErrors.email) {
          setEmailError("Enter a valid email address.");
        }
        if (err.fieldErrors.password) {
          setPasswordError("Password must be 12–128 characters.");
        }
        if (err.fieldErrors.workspace_name) {
          setWorkspaceError("Workspace name must be 2–120 characters.");
        }
        setFormError(err.message);
      } else {
        setFormError("Unable to create account right now. Please try again.");
      }
      setErrorCount((n) => n + 1);
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      footer={
        <p>
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </p>
      }
    >
      <div className="space-y-5">
        <div>
          <h1 className="text-lg font-semibold text-heading">Create account</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Set up your admin account and organization workspace.
          </p>
        </div>

        {formError && (
          <div
            ref={errorAlertRef}
            role="alert"
            tabIndex={-1}
            className="rounded-md border border-danger bg-danger-bg px-3.5 py-2.5 text-sm text-danger-fg focus:outline-none"
          >
            {formError}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="register-email" className="block text-sm font-medium text-heading">
              Email
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? "register-email-error" : undefined}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            />
            {emailError && (
              <p id="register-email-error" className="text-xs text-danger-fg">
                {emailError}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="register-password" className="block text-sm font-medium text-heading">
              Password
            </label>
            <div className="relative flex items-center">
              <input
                id="register-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={showPasswordHelperAsError}
                aria-describedby="register-password-help"
                className="h-9 w-full rounded-md border border-input bg-background pr-10 pl-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute right-0.5 size-8"
              >
                {showPassword ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </Button>
            </div>
            <p
              id="register-password-help"
              className={
                showPasswordHelperAsError
                  ? "text-xs font-medium text-danger-fg"
                  : "text-xs text-muted-foreground"
              }
            >
              12–128 characters
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="register-workspace" className="block text-sm font-medium text-heading">
              Workspace name
            </label>
            <input
              id="register-workspace"
              name="workspace_name"
              type="text"
              autoComplete="organization"
              required
              minLength={2}
              maxLength={120}
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              aria-invalid={Boolean(workspaceError)}
              aria-describedby={
                workspaceError ? "register-workspace-error" : "register-workspace-help"
              }
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            />
            {workspaceError ? (
              <p id="register-workspace-error" className="text-xs text-danger-fg">
                {workspaceError}
              </p>
            ) : (
              <p id="register-workspace-help" className="text-xs text-muted-foreground">
                2–120 characters
              </p>
            )}
          </div>

          <Button
            type="submit"
            variant="primary"
            size="md"
            className="w-full"
            disabled={submitting}
          >
            {submitting ? "Creating account…" : "Create account"}
          </Button>
        </form>
      </div>
    </AuthLayout>
  );
}
