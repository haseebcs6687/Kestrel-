import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const SCREENSHOT_DIR =
  process.env.KESTREL_E2E_SCREENSHOT_DIR ?? path.join(os.tmpdir(), "evidence", "screenshots");

function trackRuntimeErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on("console", (msg) => {
    // A visitor without a session gets 401 from the refresh probe; the browser logs it as an error.
    const expectedSignedOutProbe =
      msg.location().url.endsWith("/api/v1/auth/refresh") && msg.text().includes("401");
    if (msg.type() === "error" && !expectedSignedOutProbe) {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  page.on("response", (res) => {
    if (res.status() >= 500) {
      errors.push(`http_${res.status()}: ${res.url()}`);
    }
  });
  return errors;
}

async function registerWorkspaceAdmin(
  page: Page,
  { email, workspaceName }: { email: string; workspaceName: string },
) {
  await page.goto("/register");
  await expect(page.getByRole("heading", { name: /create account/i })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("E2eStrongPass123!");
  await page.getByLabel("Workspace name", { exact: true }).fill(workspaceName);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
}

test.describe("Kestrel end-to-end flows", () => {
  test("register -> auto-login -> reload session persistence -> logout", async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    const email = `e2e-auth-${Date.now()}@example.com`;

    await registerWorkspaceAdmin(page, {
      email,
      workspaceName: "E2E Auth Workspace",
    });

    // Hard reload verifies HttpOnly refresh cookie restores in-memory access token cleanly.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    const menuTrigger = page.getByRole("button", { name: `Account menu for ${email}` });
    await expect(menuTrigger).toBeVisible();

    await menuTrigger.click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("admin creates one-time API key on /api-keys and adds model price on /pricing", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    const email = `e2e-setup-${Date.now()}@example.com`;

    await registerWorkspaceAdmin(page, {
      email,
      workspaceName: "E2E Setup Workspace",
    });

    await page.getByRole("link", { name: "API Keys" }).click();
    await expect(page).toHaveURL(/\/api-keys$/);
    await expect(page.getByRole("heading", { name: "API Keys", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Create API key" }).first().click();
    const keyDialog = page.getByRole("dialog");
    await keyDialog.getByLabel(/name/i).fill("E2E Ingest Key");
    await keyDialog.getByRole("button", { name: "Create key" }).click();

    const revealedInput = page.getByTestId("revealed-api-key");
    await expect(revealedInput).toBeVisible();
    await expect(revealedInput).toHaveValue(/^kst_[A-Za-z0-9_-]+/);

    // Dismiss one-time reveal dialog and ensure secret is gone from DOM while key row persists.
    const revealDialog = page.getByRole("dialog");
    await revealDialog
      .getByRole("button", { name: /done|close/i })
      .first()
      .click();
    await expect(page.getByTestId("revealed-api-key")).toHaveCount(0);
    await expect(page.getByText("E2E Ingest Key")).toBeVisible();

    await page.getByRole("link", { name: "Pricing" }).click();
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(page.getByRole("heading", { name: "Pricing", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Add price" }).first().click();
    const priceDialog = page.getByRole("dialog");
    await priceDialog.getByLabel("Provider").fill("openai");
    await priceDialog.getByLabel("Model").fill("e2e-gpt-4o");
    await priceDialog.getByLabel("Input USD / 1M tokens").fill("0.15");
    await priceDialog.getByLabel("Output USD / 1M tokens").fill("0.60");
    await priceDialog.getByLabel("Source URL").fill("https://example.com/e2e-prices");
    await priceDialog.getByRole("button", { name: "Save price" }).click();

    await expect(page.getByText("e2e-gpt-4o")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("navigation smoke across all pages and dark desktop/mobile screenshots", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    const email = `e2e-nav-${Date.now()}@example.com`;

    await registerWorkspaceAdmin(page, {
      email,
      workspaceName: "E2E Nav Workspace",
    });

    const routeExpectations: Array<{ link: string; urlPattern: RegExp; heading: string }> = [
      { link: "Usage", urlPattern: /\/usage$/, heading: "Usage" },
      { link: "Costs", urlPattern: /\/costs$/, heading: "Costs" },
      { link: "Performance", urlPattern: /\/performance$/, heading: "Performance" },
      { link: "Providers", urlPattern: /\/providers$/, heading: "Providers" },
      { link: "Alerts", urlPattern: /\/alerts$/, heading: "Alerts" },
      { link: "Users", urlPattern: /\/users$/, heading: "Users" },
      { link: "Audit Log", urlPattern: /\/audit$/, heading: "Audit Log" },
      { link: "Settings", urlPattern: /\/settings$/, heading: "Settings" },
    ];

    for (const item of routeExpectations) {
      await page.getByRole("link", { name: item.link, exact: true }).click();
      await expect(page).toHaveURL(item.urlPattern);
      await expect(page.getByRole("heading", { name: item.heading, level: 1 })).toBeVisible();
    }

    // Switch to dark theme on /settings and capture desktop + mobile screenshots cleanly.
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    await page.getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();

    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "dashboard-dark-desktop.png"),
      fullPage: true,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "dashboard-dark-mobile.png"),
      fullPage: true,
    });

    expect(errors).toEqual([]);
  });
});
