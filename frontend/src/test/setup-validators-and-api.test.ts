import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, SAFE_CONTRACT_ERROR_MESSAGE, setAccessToken, clearAccessToken } from "@/lib/api";
import {
  createApiKey,
  listApiKeys,
  parseApiKeyCreatedResponse,
  parseApiKeyReadList,
  revokeApiKey,
} from "@/lib/api/apiKeys";
import {
  backfillPrices,
  createPrice,
  listPrices,
  listUnpriced,
  parseBackfillResponse,
  parsePriceRead,
  parsePriceReadList,
  parseUnpricedModelList,
} from "@/lib/api/pricing";
import { _resetSessionStateForTests } from "@/lib/api/session";
import { formatPricePer1M } from "@/lib/format";
import {
  extractSafeHttpHostname,
  validateApiKeyName,
  validateEffectiveFromDate,
  validateModelName,
  validateProvider,
  validateSourceUrl,
  validateUsdPer1m,
} from "@/lib/validation/setupForms";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Setup form validators, formatPricePer1M, contracts, and API clients", () => {
  beforeEach(() => {
    _resetSessionStateForTests();
    setAccessToken("tok-setup");
  });

  afterEach(() => {
    clearAccessToken();
    vi.unstubAllGlobals();
  });

  it("formatPricePer1M formats 8-decimal strings without float arithmetic and rejects invalid shapes", () => {
    expect(formatPricePer1M("2.50000000")).toBe("$2.50");
    expect(formatPricePer1M("0.07500000")).toBe("$0.075");
    expect(formatPricePer1M("0.00012500")).toBe("$0.000125");
    expect(formatPricePer1M("0.00000000")).toBe("$0.00");
    expect(formatPricePer1M("1234.50000000")).toBe("$1,234.50");
    expect(formatPricePer1M("0.00000001")).toBe("$0.00000001");

    expect(() => formatPricePer1M("2.5")).toThrow(ApiError);
    expect(() => formatPricePer1M("1e-5")).toThrow(ApiError);

    const formsSource = fs.readFileSync(
      path.resolve(import.meta.dirname, "../lib/validation/setupForms.ts"),
      "utf8",
    );
    expect(formsSource).not.toContain("parseFloat");
    expect(formsSource).toContain("BigInt(");
  });

  it("validates API key names, providers, models, exact USD rates, URLs, and UTC dates", () => {
    expect(validateApiKeyName("  prod-gateway  ")).toEqual({ ok: true, value: "prod-gateway" });
    expect(validateApiKeyName("   ").ok).toBe(false);
    expect(validateApiKeyName("a".repeat(121)).ok).toBe(false);
    expect(validateApiKeyName("bad\u0007name").ok).toBe(false);

    expect(validateProvider("  OpenAI  ")).toEqual({ ok: true, value: "openai" });
    expect(validateProvider("google_vertex-1.0")).toEqual({
      ok: true,
      value: "google_vertex-1.0",
    });
    expect(validateProvider("-bad").ok).toBe(false);
    expect(validateProvider("a".repeat(65)).ok).toBe(false);

    expect(validateModelName("  gpt-4o-mini  ")).toEqual({ ok: true, value: "gpt-4o-mini" });
    expect(validateModelName("").ok).toBe(false);
    expect(validateModelName("m".repeat(129)).ok).toBe(false);

    expect(validateUsdPer1m("0")).toEqual({ ok: true, value: "0.00000000" });
    expect(validateUsdPer1m("2.5")).toEqual({ ok: true, value: "2.50000000" });
    expect(validateUsdPer1m("0.00000001")).toEqual({ ok: true, value: "0.00000001" });
    expect(validateUsdPer1m("100000")).toEqual({ ok: true, value: "100000.00000000" });
    expect(validateUsdPer1m("1e-4").ok).toBe(false);
    expect(validateUsdPer1m("-0.01").ok).toBe(false);
    expect(validateUsdPer1m("0.123456789").ok).toBe(false);
    expect(validateUsdPer1m("100000.00000001").ok).toBe(false);

    expect(validateSourceUrl("https://example.com/pricing")).toEqual({
      ok: true,
      value: "https://example.com/pricing",
    });
    expect(validateSourceUrl("http://localhost:8080/rates").ok).toBe(true);
    expect(validateSourceUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateSourceUrl("ftp://example.com/rates").ok).toBe(false);
    expect(validateSourceUrl("https://user:pass@example.com/rates").ok).toBe(false);
    expect(validateSourceUrl(`https://example.com/${"a".repeat(2040)}`).ok).toBe(false);

    expect(extractSafeHttpHostname("https://example.com/kestrel-demo-prices")).toBe("example.com");
    expect(extractSafeHttpHostname("javascript:alert(1)")).toBeNull();
    expect(extractSafeHttpHostname("https://user:pw@example.com/pricing")).toBeNull();

    const fixedNow = new Date("2026-12-07T12:00:00Z");
    expect(validateEffectiveFromDate("2000-01-01", fixedNow)).toEqual({
      ok: true,
      value: "2000-01-01",
    });
    expect(validateEffectiveFromDate("2027-12-08", fixedNow)).toEqual({
      ok: true,
      value: "2027-12-08",
    });
    expect(validateEffectiveFromDate("1999-12-31", fixedNow).ok).toBe(false);
    expect(validateEffectiveFromDate("2027-12-09", fixedNow).ok).toBe(false);
    expect(validateEffectiveFromDate("2026-02-30", fixedNow).ok).toBe(false);
  });

  it("validates API key and pricing payloads at runtime and never leaks server body", () => {
    const syntheticPrefix = ["kst", "test", "0000"].join("_");
    const validKeyList = [
      {
        id: "k-1",
        name: "prod",
        key_prefix: syntheticPrefix,
        created_at: "2026-12-01T00:00:00Z",
        last_used_at: null,
        revoked_at: null,
        created_by_user_id: "u-1",
      },
    ];
    expect(parseApiKeyReadList(validKeyList)).toHaveLength(1);
    expect(
      parseApiKeyCreatedResponse({
        id: "k-1",
        name: "prod",
        key_prefix: syntheticPrefix,
        key: ["kst", "secret", "0000"].join("_"),
        created_at: "2026-12-01T00:00:00Z",
      }).key,
    ).toBe(["kst", "secret", "0000"].join("_"));

    const validPrice = {
      id: "p-1",
      provider: "openai",
      model: "demo-gpt-4o",
      input_per_1m_usd: "2.50000000",
      output_per_1m_usd: "10.00000000",
      source_url: "https://example.com/kestrel-demo-prices",
      effective_from: "2026-11-01",
      created_by_user_id: "u-1",
      created_at: "2026-12-01T00:00:00Z",
    };
    expect(parsePriceRead(validPrice).model).toBe("demo-gpt-4o");
    expect(parsePriceReadList([validPrice])).toHaveLength(1);
    expect(
      parseUnpricedModelList([
        {
          provider: "openai",
          model: "demo-unpriced",
          event_count: 10,
          first_seen_at: "2026-12-01T00:00:00Z",
          last_seen_at: "2026-12-02T00:00:00Z",
        },
      ]),
    ).toHaveLength(1);
    expect(parseBackfillResponse({ updated: 5, skipped: 1, more_available: false })).toEqual({
      updated: 5,
      skipped: 1,
      more_available: false,
    });

    const maliciousCases = [
      () => parseApiKeyReadList({ not: "array" }),
      () => parseApiKeyCreatedResponse({ id: "1", name: "SECRET_LEAK" }),
      () => parsePriceRead({ ...validPrice, input_per_1m_usd: "2.5" }),
      () => parsePriceReadList("SECRET_LEAK"),
      () => parseUnpricedModelList([{ provider: "openai", model: "m", event_count: -1 }]),
      () => parseBackfillResponse({ updated: "SECRET_LEAK", skipped: 0, more_available: false }),
    ];
    for (const run of maliciousCases) {
      try {
        run();
        expect.fail("Expected contract error");
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError);
        const apiErr = err as ApiError;
        expect(apiErr.kind).toBe("contract");
        expect(apiErr.message).toBe(SAFE_CONTRACT_ERROR_MESSAGE);
        expect(apiErr.message).not.toContain("SECRET_LEAK");
      }
    }
  });

  it("builds URLSearchParams and hits expected API endpoints for apiKeys and pricing", async () => {
    const calls: Array<{ url: string; method: string; cache?: RequestCache; body?: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({
          url,
          method: init?.method ?? "GET",
          cache: init?.cache,
          body: typeof init?.body === "string" ? init.body : undefined,
        });

        if (url.endsWith("/api/v1/api-keys") && (!init?.method || init.method === "GET")) {
          return jsonResponse([]);
        }
        if (url.endsWith("/api/v1/api-keys") && init?.method === "POST") {
          const mockPrefix = ["kst", "mock", "0000"].join("_");
          const mockKey = `${mockPrefix}_val`;
          return jsonResponse(
            {
              id: "k-1",
              name: "ci-key",
              key_prefix: mockPrefix,
              key: mockKey,
              created_at: "2026-12-07T00:00:00Z",
            },
            201,
          );
        }
        if (url.endsWith("/api/v1/api-keys/k-1/revoke")) {
          return new Response(null, { status: 204 });
        }
        if (url.includes("/api/v1/pricing/models") && (!init?.method || init.method === "GET")) {
          return jsonResponse([]);
        }
        if (url.endsWith("/api/v1/pricing/models") && init?.method === "POST") {
          return jsonResponse(
            {
              id: "p-1",
              provider: "openai",
              model: "m1",
              input_per_1m_usd: "1.00000000",
              output_per_1m_usd: "2.00000000",
              source_url: "https://example.com/p",
              effective_from: "2026-12-07",
              created_by_user_id: "u-1",
              created_at: "2026-12-07T00:00:00Z",
            },
            201,
          );
        }
        if (url.includes("/api/v1/pricing/unpriced")) {
          return jsonResponse([]);
        }
        if (url.endsWith("/api/v1/pricing/backfill")) {
          return jsonResponse({ updated: 3, skipped: 0, more_available: false });
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    expect(await listApiKeys()).toEqual([]);
    const created = await createApiKey({ name: "ci-key" });
    expect(created.key).toBe("kst_mock_0000_val");
    await revokeApiKey("k-1");

    await listPrices({ limit: 50, provider: "openai" });
    await createPrice({
      provider: "openai",
      model: "m1",
      input_per_1m_usd: "1.00000000",
      output_per_1m_usd: "2.00000000",
      source_url: "https://example.com/p",
      effective_from: "2026-12-07",
    });
    await listUnpriced(90);
    await backfillPrices({});

    expect(calls[0]?.cache).toBe("no-store");
    expect(calls[1]?.cache).toBe("no-store");
    expect(calls[2]?.url).toContain("/api/v1/api-keys/k-1/revoke");
    expect(calls[3]?.url).toContain("/api/v1/pricing/models?limit=50&provider=openai");
    expect(calls[5]?.url).toContain("/api/v1/pricing/unpriced?days=90");
    expect(calls[6]?.body).toBe("{}");
  });
});
