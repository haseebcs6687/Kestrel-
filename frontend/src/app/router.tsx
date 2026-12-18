import { Suspense, lazy, type ReactNode } from "react";
import { Navigate, type RouteObject } from "react-router";
import { PublicOnly, RequireAuth } from "@/components/auth/RouteGuards";
import { Skeleton } from "@/components/common/Skeleton";
import { AppShell } from "@/components/layout/AppShell";
import { LoginPage } from "@/pages/LoginPage";
import { RegisterPage } from "@/pages/RegisterPage";

const LazyDashboardPage = lazy(() =>
  import("@/pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
const LazyUsagePage = lazy(() =>
  import("@/pages/UsagePage").then((m) => ({ default: m.UsagePage })),
);
const LazyCostsPage = lazy(() =>
  import("@/pages/CostsPage").then((m) => ({ default: m.CostsPage })),
);
const LazyPerformancePage = lazy(() =>
  import("@/pages/PerformancePage").then((m) => ({ default: m.PerformancePage })),
);
const LazyAlertsPage = lazy(() =>
  import("@/pages/AlertsPage").then((m) => ({ default: m.AlertsPage })),
);
const LazyProvidersPage = lazy(() =>
  import("@/pages/ProvidersPage").then((m) => ({ default: m.ProvidersPage })),
);
const LazyApiKeysPage = lazy(() =>
  import("@/pages/ApiKeysPage").then((m) => ({ default: m.ApiKeysPage })),
);
const LazyPricingPage = lazy(() =>
  import("@/pages/PricingPage").then((m) => ({ default: m.PricingPage })),
);
const LazyUsersPage = lazy(() =>
  import("@/pages/UsersPage").then((m) => ({ default: m.UsersPage })),
);
const LazyAuditLogsPage = lazy(() =>
  import("@/pages/AuditLogsPage").then((m) => ({ default: m.AuditLogsPage })),
);
const LazySettingsPage = lazy(() =>
  import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const LazyNotFoundPage = lazy(() =>
  import("@/pages/NotFoundPage").then((m) => ({ default: m.NotFoundPage })),
);

function withRouteSuspense(element: ReactNode): ReactNode {
  return <Suspense fallback={<Skeleton className="h-40 w-full" />}>{element}</Suspense>;
}

export function buildRoutes(includeDesignSystem: boolean): RouteObject[] {
  const routes: RouteObject[] = [
    { path: "/", element: <Navigate to="/dashboard" replace /> },
    {
      element: <PublicOnly />,
      children: [
        { path: "/login", element: <LoginPage /> },
        { path: "/register", element: <RegisterPage /> },
      ],
    },
    {
      element: <RequireAuth />,
      children: [
        {
          element: <AppShell />,
          children: [
            { path: "/dashboard", element: withRouteSuspense(<LazyDashboardPage />) },
            { path: "/usage", element: withRouteSuspense(<LazyUsagePage />) },
            { path: "/costs", element: withRouteSuspense(<LazyCostsPage />) },
            { path: "/performance", element: withRouteSuspense(<LazyPerformancePage />) },
            { path: "/alerts", element: withRouteSuspense(<LazyAlertsPage />) },
            { path: "/providers", element: withRouteSuspense(<LazyProvidersPage />) },
            { path: "/api-keys", element: withRouteSuspense(<LazyApiKeysPage />) },
            { path: "/pricing", element: withRouteSuspense(<LazyPricingPage />) },
            { path: "/users", element: withRouteSuspense(<LazyUsersPage />) },
            { path: "/audit", element: withRouteSuspense(<LazyAuditLogsPage />) },
            { path: "/settings", element: withRouteSuspense(<LazySettingsPage />) },
          ],
        },
      ],
    },
  ];

  if (import.meta.env.DEV && includeDesignSystem) {
    const LazyDesignSystemPage = lazy(() => import("@/pages/DesignSystemPage"));
    routes.push({
      element: <AppShell />,
      children: [
        {
          path: "/design-system",
          element: withRouteSuspense(<LazyDesignSystemPage />),
        },
      ],
    });
  }

  routes.push({ path: "*", element: withRouteSuspense(<LazyNotFoundPage />) });

  return routes;
}
