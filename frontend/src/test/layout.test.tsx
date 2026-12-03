import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { ThemeProvider } from "@/app/theme";
import { AppShell } from "@/components/layout/AppShell";
import { SIDEBAR_STORAGE_KEY } from "@/lib/storage";

describe("AppShell and Sidebar navigation", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("renders only enabled navigation items and sets aria-current on active route", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <ThemeProvider>
          <AppShell>
            <div>Dashboard content</div>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const dashboardLink = within(nav).getByRole("link", { name: "Dashboard" });
    expect(dashboardLink).toHaveAttribute("aria-current", "page");

    expect(within(nav).queryByText("Usage")).not.toBeInTheDocument();
    expect(within(nav).queryByText("Costs")).not.toBeInTheDocument();
    expect(within(nav).queryByText("API Keys")).not.toBeInTheDocument();
    expect(within(nav).queryByText("Users")).not.toBeInTheDocument();
    expect(within(nav).queryByText("Audit Log")).not.toBeInTheDocument();
    expect(screen.getByText("Not signed in")).toBeInTheDocument();
  });

  it("toggles sidebar collapsed state and persists it to localStorage", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <ThemeProvider>
          <AppShell>
            <div>Content</div>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    const toggleBtn = screen.getByRole("button", { name: "Collapse sidebar" });
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

    await user.click(toggleBtn);
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("collapsed");
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("opens mobile drawer and closes it when Escape is pressed", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <ThemeProvider>
          <AppShell>
            <div>Content</div>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    expect(screen.getByRole("dialog", { name: "Navigation menu" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument();
  });
});
