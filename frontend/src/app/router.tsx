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
const LazyApiKeysPage = lazy(() =>
  import("@/pages/ApiKeysPage").then((m) => ({ default: m.ApiKeysPage })),
);
const LazyPricingPage = lazy(() =>
  import("@/pages/PricingPage").then((m) => ({ default: m.PricingPage })),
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
            { path: "/api-keys", element: withRouteSuspense(<LazyApiKeysPage />) },
            { path: "/pricing", element: withRouteSuspense(<LazyPricingPage />) },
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
