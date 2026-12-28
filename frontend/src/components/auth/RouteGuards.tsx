import { WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router";
import { useAuth } from "@/app/auth";
import { safeNextPath } from "@/app/redirect";
import { Skeleton } from "@/components/common/Skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const SLOW_SERVER_HINT_MS = 5_000;

function SessionLoadingScreen() {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_SERVER_HINT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <main
      className="flex min-h-screen items-center justify-center bg-background p-6"
      aria-busy="true"
    >
      <div className="w-full max-w-sm space-y-3" role="status" aria-label="Loading session">
        <span className="sr-only">Checking session…</span>
        <Skeleton className="h-8 w-36" />
        <Skeleton className="h-32 w-full" />
        {slow && (
          <p className="text-center text-sm text-muted-foreground">
            Still connecting. A sleeping server can take up to a minute to wake up.
          </p>
        )}
      </div>
    </main>
  );
}

function ServerUnavailableScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <Card className="w-full max-w-md">
        <CardContent className="flex flex-col items-center py-8 text-center">
          <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-danger-bg text-danger-fg">
            <WifiOff className="size-5" aria-hidden="true" />
          </div>
          <h1 className="text-base font-semibold text-heading">Can&apos;t reach the server</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Kestrel cannot verify your session right now. Check your connection and try again.
          </p>
          <Button type="button" variant="primary" size="md" className="mt-5" onClick={onRetry}>
            Retry
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}

export function RequireAuth() {
  const { status, sessionExpired, signedOut, retry } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return <SessionLoadingScreen />;
  }

  if (status === "unavailable") {
    return <ServerUnavailableScreen onRetry={() => void retry()} />;
  }

  if (status === "unauthenticated") {
    // This guard re-renders before the sign-out handler navigates, so it must not add ?next= here.
    if (signedOut) {
      return <Navigate to="/login" replace />;
    }
    if (sessionExpired) {
      return <Navigate to="/login?reason=expired" replace />;
    }
    const target = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(target)}`} replace />;
  }

  return <Outlet />;
}

export function PublicOnly() {
  const { status, retry } = useAuth();
  const [searchParams] = useSearchParams();

  if (status === "loading") {
    return <SessionLoadingScreen />;
  }

  if (status === "unavailable") {
    return <ServerUnavailableScreen onRetry={() => void retry()} />;
  }

  if (status === "authenticated") {
    const nextTarget = safeNextPath(searchParams.get("next"));
    return <Navigate to={nextTarget} replace />;
  }

  return <Outlet />;
}
