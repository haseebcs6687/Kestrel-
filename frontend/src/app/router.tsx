import { Suspense, lazy } from "react";
import { Navigate, type RouteObject } from "react-router";
import { PublicOnly, RequireAuth } from "@/components/auth/RouteGuards";
import { Skeleton } from "@/components/common/Skeleton";
import { AppShell } from "@/components/layout/AppShell";
import { ApiKeysPage } from "@/pages/ApiKeysPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { LoginPage } from "@/pages/LoginPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { PricingPage } from "@/pages/PricingPage";
import { RegisterPage } from "@/pages/RegisterPage";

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
            { path: "/dashboard", element: <DashboardPage /> },
            { path: "/api-keys", element: <ApiKeysPage /> },
            { path: "/pricing", element: <PricingPage /> },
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
          element: (
            <Suspense fallback={<Skeleton className="h-40 w-full" />}>
              <LazyDesignSystemPage />
            </Suspense>
          ),
        },
      ],
    });
  }

  routes.push({ path: "*", element: <NotFoundPage /> });

  return routes;
}
