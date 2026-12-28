import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import {
  ApiError,
  RefreshUnavailableError,
  clearAccessToken,
  demoLoginRequest,
  fetchMeRequest,
  loginRequest,
  logoutRequest,
  refreshSession,
  registerRequest,
  setAccessToken,
  setSessionExpiredHandler,
} from "@/lib/api";
import type { MeResponse, WorkspaceRead } from "@/lib/types";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "unavailable";

interface BootstrapResult {
  status: Exclude<AuthStatus, "loading">;
  user: MeResponse | null;
}

export interface RegisterOutcome {
  autoLoggedIn: boolean;
}

interface AuthContextValue {
  status: AuthStatus;
  user: MeResponse | null;
  workspace: WorkspaceRead | null;
  sessionExpired: boolean;
  /** True after an explicit sign-out, until the next sign-in. */
  signedOut: boolean;
  login: (email: string, password: string) => Promise<void>;
  demoLogin: () => Promise<void>;
  register: (email: string, password: string, workspaceName: string) => Promise<RegisterOutcome>;
  logout: () => Promise<void>;
  retry: () => Promise<void>;
  clearSessionExpiredNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Module-level bootstrap promise prevents React.StrictMode double-effect mounts from triggering
// two concurrent refresh requests against a rotating cookie.
let inflightBootstrap: Promise<BootstrapResult> | null = null;

async function runBootstrapSession(): Promise<BootstrapResult> {
  try {
    const token = await refreshSession();
    if (!token) {
      return { status: "unauthenticated", user: null };
    }
    const me = await fetchMeRequest();
    return { status: "authenticated", user: me };
  } catch (err) {
    if (err instanceof RefreshUnavailableError) {
      return { status: "unavailable", user: null };
    }
    if (err instanceof ApiError && (err.kind === "network" || (err.status ?? 0) >= 500)) {
      return { status: "unavailable", user: null };
    }
    clearAccessToken();
    return { status: "unauthenticated", user: null };
  }
}

function bootstrapSessionIdempotent(): Promise<BootstrapResult> {
  if (!inflightBootstrap) {
    inflightBootstrap = runBootstrapSession().finally(() => {
      inflightBootstrap = null;
    });
  }
  return inflightBootstrap;
}

export function _resetAuthBootstrapForTests(): void {
  inflightBootstrap = null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<MeResponse | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  const applyBootstrap = useCallback(async () => {
    const result = await bootstrapSessionIdempotent();
    setUser(result.user);
    setStatus(result.status);
  }, []);

  useEffect(() => {
    let active = true;
    void bootstrapSessionIdempotent().then((result) => {
      if (!active) return;
      setUser(result.user);
      setStatus(result.status);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      clearAccessToken();
      queryClient.clear();
      setUser(null);
      setSessionExpired(true);
      setStatus("unauthenticated");
    });
    return () => {
      setSessionExpiredHandler(null);
    };
  }, [queryClient]);

  const openSession = useCallback(
    async (accessToken: string) => {
      setAccessToken(accessToken);
      try {
        const me = await fetchMeRequest();
        queryClient.clear();
        setSessionExpired(false);
        setSignedOut(false);
        setUser(me);
        setStatus("authenticated");
      } catch (err) {
        clearAccessToken();
        setUser(null);
        setStatus("unauthenticated");
        throw err;
      }
    },
    [queryClient],
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const tokenResp = await loginRequest({ email, password });
      await openSession(tokenResp.access_token);
    },
    [openSession],
  );

  const demoLogin = useCallback(async () => {
    const tokenResp = await demoLoginRequest();
    await openSession(tokenResp.access_token);
  }, [openSession]);

  const register = useCallback(
    async (email: string, password: string, workspaceName: string): Promise<RegisterOutcome> => {
      await registerRequest({
        email,
        password,
        workspace_name: workspaceName,
      });

      try {
        await login(email, password);
        return { autoLoggedIn: true };
      } catch {
        setUser(null);
        setStatus("unauthenticated");
        return { autoLoggedIn: false };
      }
    },
    [login],
  );

  const logout = useCallback(async () => {
    try {
      await logoutRequest();
    } finally {
      clearAccessToken();
      queryClient.clear();
      setSessionExpired(false);
      setSignedOut(true);
      setUser(null);
      setStatus("unauthenticated");
    }
  }, [queryClient]);

  const retry = useCallback(async () => {
    setStatus("loading");
    await applyBootstrap();
  }, [applyBootstrap]);

  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpired(false);
  }, []);

  return (
    <AuthContext
      value={{
        status,
        user,
        workspace: user?.workspace ?? null,
        sessionExpired,
        signedOut,
        login,
        demoLogin,
        register,
        logout,
        retry,
        clearSessionExpiredNotice,
      }}
    >
      {children}
    </AuthContext>
  );
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
