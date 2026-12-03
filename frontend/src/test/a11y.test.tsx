import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { ThemeProvider } from "@/app/theme";
import { AppShell } from "@/components/layout/AppShell";
import { DashboardPage } from "@/pages/DashboardPage";
import DesignSystemPage from "@/pages/DesignSystemPage";

describe("Accessibility (axe-core)", () => {
  it("has no axe violations on AppShell + DashboardPage", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <ThemeProvider>
          <AppShell>
            <DashboardPage />
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("has no axe violations on DesignSystemPage", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/design-system"]}>
        <ThemeProvider>
          <DesignSystemPage />
        </ThemeProvider>
      </MemoryRouter>,
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
