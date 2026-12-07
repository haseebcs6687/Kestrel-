import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { AuthProvider, _resetAuthBootstrapForTests } from "@/app/auth";
import { ThemeProvider } from "@/app/theme";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { clearAccessToken } from "@/lib/api/tokenStore";
import { PricingPage } from "@/pages/PricingPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeAuthFetch(role: "admin" | "viewer" = "admin") {
  return (url: string): Response | null => {
    if (url.endsWith("/api/v1/auth/refresh")) {
      return jsonResponse({ access_token: "tok-pricing", token_type: "bearer", expires_in: 900 });
    }
    if (url.endsWith("/api/v1/auth/me")) {
      return jsonResponse({
        id: "u-1",
        email: `${role}@example.com`,
        role,
        is_active: true,
        workspace_id: "ws-1",
        created_at: "2026-12-01T00:00:00Z",
        last_login_at: null,
        workspace: { id: "ws-1", name: "Acme AI", slug: "acme-ai" },
      });
    }
    return null;
  };
}

function renderPricingPage(qc?: QueryClient) {
  const client =
    qc ??
    new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/pricing"]}>
        <ThemeProvider>
          <AuthProvider>
            <PricingPage />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { qc: client, ...view };
}

describe("PricingPage read/write workflows, RBAC, URL safety, and accessibility", () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    _resetAuthBootstrapForTests();
    _resetSessionStateForTests();
    clearAccessToken();
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    const errors = consoleErrorSpy.mock.calls;
    const warnings = consoleWarnSpy.mock.calls;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("allows viewer read-only access with safe links and hides all mutation actions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authResp = makeAuthFetch("viewer")(url);
        if (authResp) return authResp;
        if (url.includes("/api/v1/pricing/models")) {
          return jsonResponse([
            {
              id: "p-1",
              provider: "google",
              model: "demo-gemini-flash",
              input_per_1m_usd: "0.07500000",
              output_per_1m_usd: "0.30000000",
              source_url: "https://example.com/kestrel-demo-prices",
              effective_from: "2026-11-01",
              created_by_user_id: "u-1",
              created_at: "2026-12-01T00:00:00Z",
            },
            {
              id: "p-bad",
              provider: "custom",
              model: "<script>x</script>",
              input_per_1m_usd: "1.00000000",
              output_per_1m_usd: "2.00000000",
              source_url: "javascript:alert(1)",
              effective_from: "2026-11-02",
              created_by_user_id: "u-1",
              created_at: "2026-12-01T00:00:00Z",
            },
          ]);
        }
        if (url.includes("/api/v1/pricing/unpriced")) {
          return jsonResponse([
            {
              provider: "openai",
              model: "demo-unpriced-preview",
              event_count: 150,
              first_seen_at: "2026-11-15T00:00:00Z",
              last_seen_at: "2026-12-07T00:00:00Z",
            },
          ]);
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const { container } = renderPricingPage();
    expect(await screen.findByText("demo-gemini-flash")).toBeInTheDocument();
    expect(screen.getByText("$0.075")).toBeInTheDocument();
    expect(screen.getByText("$0.30")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "example.com" })).toHaveAttribute(
      "href",
      "https://example.com/kestrel-demo-prices",
    );

    // Non-http source_url renders plain text instead of link and escapes XSS model
    expect(screen.getByText("javascript:alert(1)").tagName).not.toBe("A");
    expect(screen.getByText("<script>x</script>")).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();

    expect(screen.getByText("demo-unpriced-preview")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add price" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Backfill costs" })).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("supports admin prefilled Add price validation/409, limit note at 100 rows, and Backfill invalidation", async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    let postPriceCount = 0;

    const hundredPrices = Array.from({ length: 100 }, (_, idx) => ({
      id: `p-${idx}`,
      provider: "openai",
      model: `model-${idx}`,
      input_per_1m_usd: "1.00000000",
      output_per_1m_usd: "2.00000000",
      source_url: "https://example.com/prices",
      effective_from: "2026-12-01",
      created_by_user_id: "u-1",
      created_at: "2026-12-01T00:00:00Z",
    }));

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const authResp = makeAuthFetch("admin")(url);
        if (authResp) return authResp;
        if (url.includes("/api/v1/pricing/models") && (!init?.method || init.method === "GET")) {
          return jsonResponse(hundredPrices);
        }
        if (url.includes("/api/v1/pricing/unpriced")) {
          return jsonResponse([
            {
              provider: "openai",
              model: "demo-unpriced-preview",
              event_count: 500,
              first_seen_at: "2026-11-15T00:00:00Z",
              last_seen_at: "2026-12-07T00:00:00Z",
            },
          ]);
        }
        if (url.endsWith("/api/v1/pricing/models") && init?.method === "POST") {
          postPriceCount += 1;
          if (postPriceCount === 1) {
            return jsonResponse({ detail: "Duplicate price" }, 409);
          }
          return jsonResponse(
            {
              id: "p-new",
              provider: "openai",
              model: "demo-unpriced-preview",
              input_per_1m_usd: "1.50000000",
              output_per_1m_usd: "3.00000000",
              source_url: "https://example.com/live-check",
              effective_from: "2026-12-07",
              created_by_user_id: "u-1",
              created_at: "2026-12-07T00:00:00Z",
            },
            201,
          );
        }
        if (url.endsWith("/api/v1/pricing/backfill") && init?.method === "POST") {
          return jsonResponse({ updated: 500, skipped: 0, more_available: true });
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    const { container } = renderPricingPage(qc);
    expect(await screen.findByText("Showing the first 100 prices.")).toBeInTheDocument();

    // Prefill Add price from Unpriced models row
    const unpricedTable = screen.getByRole("table", { name: "Unpriced models" });
    await user.click(within(unpricedTable).getByRole("button", { name: "Add price" }));

    const dialog = await screen.findByRole("dialog", { name: "Add model price" });
    expect(within(dialog).getByLabelText("Provider")).toHaveValue("openai");
    expect(within(dialog).getByLabelText("Model")).toHaveValue("demo-unpriced-preview");
    expect(within(dialog).getByText(/Pricing rules are immutable once saved/i)).toBeInTheDocument();

    // Client-side validation rejects scientific notation and non-http URL
    await user.type(within(dialog).getByLabelText("Input USD / 1M tokens"), "1e-4");
    await user.type(within(dialog).getByLabelText("Output USD / 1M tokens"), "3");
    await user.type(within(dialog).getByLabelText("Source URL"), "javascript:alert(1)");
    await user.click(within(dialog).getByRole("button", { name: "Save price" }));
    expect(
      await within(dialog).findByText(/plain non-negative decimal number/i),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/valid http:\/\/ or https:\/\/ URL/i)).toBeInTheDocument();

    // Fix inputs -> first submit gets 409 conflict, second submit succeeds
    const inInput = within(dialog).getByLabelText("Input USD / 1M tokens");
    const urlInput = within(dialog).getByLabelText("Source URL");
    await user.clear(inInput);
    await user.type(inInput, "1.5");
    await user.clear(urlInput);
    await user.type(urlInput, "https://example.com/live-check");

    expect(await axe(document.body)).toHaveNoViolations();
    await user.click(within(dialog).getByRole("button", { name: "Save price" }));
    expect(
      await within(dialog).findByText("A price for this model and effective date already exists."),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Save price" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Add model price" })).not.toBeInTheDocument(),
    );

    // Backfill AlertDialog + analytics query invalidation
    await user.click(screen.getByRole("button", { name: "Backfill costs" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Run backfill" }));

    const banner = await screen.findByTestId("backfill-result-banner");
    expect(banner).toHaveTextContent(
      "Backfill complete: 500 updated, 0 skipped. More unpriced events remain",
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["analytics"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["usage"] });
    expect(await axe(container)).toHaveNoViolations();
  }, 15_000);
});
