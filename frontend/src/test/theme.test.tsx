import fs from "node:fs";
import path from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/app/theme";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { THEME_STORAGE_KEY } from "@/lib/storage";
import DesignSystemPage from "@/pages/DesignSystemPage";

describe("ThemeProvider and ThemeToggle", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    vi.restoreAllMocks();
  });

  it("defaults to light mode without dark class on html", () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(screen.getByRole("button", { name: /switch to dark theme/i })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("toggles dark mode, applies html.dark class, and persists preference", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    const btn = screen.getByRole("button", { name: /switch to dark theme/i });
    await user.click(btn);

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(screen.getByRole("button", { name: /switch to light theme/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(screen.getByRole("button", { name: /switch to light theme/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("handles throwing localStorage gracefully without crashing", async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError");
    });

    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    expect(document.documentElement.classList.contains("dark")).toBe(false);
    await user.click(screen.getByRole("button", { name: /switch to dark theme/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("updates DesignSystemPage swatch computed values immediately when theme toggles", async () => {
    const user = userEvent.setup();
    const tokensCss = fs.readFileSync(
      path.resolve(import.meta.dirname, "..", "styles", "tokens.css"),
      "utf8",
    );
    const styleEl = document.createElement("style");
    styleEl.textContent = tokensCss;
    document.head.appendChild(styleEl);

    try {
      render(
        <MemoryRouter>
          <ThemeProvider>
            <ThemeToggle />
            <DesignSystemPage />
          </ThemeProvider>
        </MemoryRouter>,
      );

      expect(screen.getByText("--background / --foreground").closest("p")?.textContent).toContain(
        "(#ffffff)",
      );

      await user.click(screen.getByRole("button", { name: /switch to dark theme/i }));
      await waitFor(() => {
        expect(screen.getByText("--background / --foreground").closest("p")?.textContent).toContain(
          "(#313533)",
        );
      });

      await user.click(screen.getByRole("button", { name: /switch to light theme/i }));
      await waitFor(() => {
        expect(screen.getByText("--background / --foreground").closest("p")?.textContent).toContain(
          "(#ffffff)",
        );
      });
    } finally {
      styleEl.remove();
    }
  });
});
