import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { buildRoutes } from "@/app/router";
import { ThemeProvider } from "@/app/theme";

describe("Router configuration", () => {
  it("includes /design-system when DEV flag is true and excludes it when false", () => {
    const devRoutes = buildRoutes(true);
    const prodRoutes = buildRoutes(false);

    const devChildPaths = devRoutes[0]?.children?.map((r) => r.path) ?? [];
    const prodChildPaths = prodRoutes[0]?.children?.map((r) => r.path) ?? [];

    expect(devChildPaths).toContain("design-system");
    expect(prodChildPaths).not.toContain("design-system");
  });

  it("renders NotFoundPage when visiting /design-system under non-dev route tree", () => {
    const router = createMemoryRouter(buildRoutes(false), {
      initialEntries: ["/design-system"],
    });
    render(
      <ThemeProvider>
        <RouterProvider router={router} />
      </ThemeProvider>,
    );
    expect(screen.getByText("Page not found")).toBeInTheDocument();
  });
});
