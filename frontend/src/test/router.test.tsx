import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, _resetAuthBootstrapForTests } from "@/app/auth";
import { buildRoutes } from "@/app/router";
import { ThemeProvider } from "@/app/theme";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { clearAccessToken } from "@/lib/api/tokenStore";

function collectRoutePaths(routes: RouteObject[]): string[] {
  const paths: string[] = [];
  for (const route of routes) {
    if (route.path) paths.push(route.path);
    if (route.children) paths.push(...collectRoutePaths(route.children));
  }
  return paths;
}

describe("Router configuration", () => {
  beforeEach(() => {
    _resetAuthBootstrapForTests();
    _resetSessionStateForTests();
    clearAccessToken();
    vi.restoreAllMocks();
  });

  it("includes /design-system when DEV flag is true and excludes it when false", () => {
    const devPaths = collectRoutePaths(buildRoutes(true));
    const prodPaths = collectRoutePaths(buildRoutes(false));

    expect(devPaths).toContain("/design-system");
    expect(prodPaths).not.toContain("/design-system");
    expect(prodPaths).toContain("/login");
    expect(prodPaths).toContain("/register");
    expect(prodPaths).toContain("/dashboard");
    expect(prodPaths).toContain("/usage");
    expect(prodPaths).toContain("/costs");
    expect(prodPaths).toContain("/performance");
    expect(prodPaths).toContain("/alerts");
    expect(prodPaths).toContain("/providers");
    expect(prodPaths).toContain("/api-keys");
    expect(prodPaths).toContain("/pricing");
    expect(prodPaths).toContain("/users");
    expect(prodPaths).toContain("/audit");
    expect(prodPaths).toContain("/settings");
  });

  it("renders NotFoundPage when visiting /design-system under non-dev route tree", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify({ detail: "No session" }), { status: 401 })),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter(buildRoutes(false), {
      initialEntries: ["/design-system"],
    });
    render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
  });
});
