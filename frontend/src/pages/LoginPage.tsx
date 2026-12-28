import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { useAuth } from "@/app/auth";
import { safeNextPath } from "@/app/redirect";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";

interface LoginLocationState {
  notice?: string;
}

export function LoginPage() {
  useDocumentTitle("Sign in · Kestrel");
  const { login, demoLogin, clearSessionExpiredNotice } = useAuth();
  // Build-time switch: only deployments that run a demo workspace show the button.
  const demoEnabled = import.meta.env.VITE_DEMO_LOGIN === "true";
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCount, setErrorCount] = useState(0);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const errorAlertRef = useRef<HTMLDivElement>(null);
  const isSubmittingRef = useRef(false);

  const stateNotice = (location.state as LoginLocationState | null)?.notice;
  const expiredReason = searchParams.get("reason") === "expired";
  const infoNotice = expiredReason
    ? "Your session expired. Please sign in again."
    : stateNotice === "Account created. Please sign in."
      ? stateNotice
      : null;

  useEffect(() => {
    if (errorMessage) {
      errorAlertRef.current?.focus();
    }
  }, [errorMessage, errorCount]);

  async function signIn(attempt: () => Promise<void>) {
    isSubmittingRef.current = true;
    setSubmitting(true);
    clearSessionExpiredNotice();

    try {
      await attempt();
      const nextTarget = safeNextPath(searchParams.get("next"));
      navigate(nextTarget, { replace: true });
    } catch (err) {
      setPassword("");
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Unable to sign in right now. Please try again.");
      }
      setErrorCount((n) => n + 1);
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleDemo() {
    if (isSubmittingRef.current) return;
    setEmailError(null);
    setPasswordError(null);
    setErrorMessage(null);
    await signIn(demoLogin);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmittingRef.current) return;

    const trimmedEmail = email.trim();
    let hasClientError = false;
    setEmailError(null);
    setPasswordError(null);
    setErrorMessage(null);

    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setEmailError("Enter a valid email address.");
      hasClientError = true;
    }
    if (password.length === 0) {
      setPasswordError("Enter your password.");
      hasClientError = true;
    }
    if (hasClientError) {
      setErrorMessage("Please enter both your email address and password.");
      setErrorCount((n) => n + 1);
      return;
    }

    await signIn(() => login(trimmedEmail, password));
  }

  return (
    <AuthLayout
      footer={
        <p>
          Need an account?{" "}
          <Link to="/register" className="font-medium text-primary hover:underline">
            Create workspace account
          </Link>
        </p>
      }
    >
      <div className="space-y-5">
        <div>
          <h1 className="text-lg font-semibold text-heading">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sign in with your workspace email and password.
          </p>
        </div>

        {infoNotice && (
          <div
            role="status"
            className="rounded-md border border-info bg-info-bg px-3.5 py-2.5 text-sm text-info-fg"
          >
            {infoNotice}
          </div>
        )}

        {errorMessage && (
          <div
            ref={errorAlertRef}
            role="alert"
            tabIndex={-1}
            className="rounded-md border border-danger bg-danger-bg px-3.5 py-2.5 text-sm text-danger-fg focus:outline-none"
          >
            {errorMessage}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="login-email" className="block text-sm font-medium text-heading">
              Email
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? "login-email-error" : undefined}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            />
            {emailError && (
              <p id="login-email-error" className="text-xs text-danger-fg">
                {emailError}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-password" className="block text-sm font-medium text-heading">
              Password
            </label>
            <div className="relative flex items-center">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(passwordError)}
                aria-describedby={passwordError ? "login-password-error" : undefined}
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
            {passwordError && (
              <p id="login-password-error" className="text-xs text-danger-fg">
                {passwordError}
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
            {submitting ? "Signing in…" : "Sign in"}
          </Button>
        </form>

        {demoEnabled && (
          <div className="space-y-2 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              size="md"
              className="w-full"
              disabled={submitting}
              onClick={() => void handleDemo()}
            >
              View live demo
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              Read-only access to sample data. No account needed.
            </p>
          </div>
        )}
      </div>
    </AuthLayout>
  );
}
