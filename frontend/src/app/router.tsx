import { Suspense, lazy } from "react";
import { Navigate, type RouteObject } from "react-router";
import { Skeleton } from "@/components/common/Skeleton";
import { AppShell } from "@/components/layout/AppShell";
import { DashboardPage } from "@/pages/DashboardPage";
import { NotFoundPage } from "@/pages/NotFoundPage";

export function buildRoutes(includeDesignSystem: boolean): RouteObject[] {
  const children: RouteObject[] = [
    { index: true, element: <Navigate to="/dashboard" replace /> },
    { path: "dashboard", element: <DashboardPage /> },
  ];

  if (import.meta.env.DEV && includeDesignSystem) {
    const LazyDesignSystemPage = lazy(() => import("@/pages/DesignSystemPage"));
    children.push({
      path: "design-system",
      element: (
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <LazyDesignSystemPage />
        </Suspense>
      ),
    });
  }

  children.push({ path: "*", element: <NotFoundPage /> });

  return [
    {
      path: "/",
      element: <AppShell />,
      children,
    },
  ];
}
