import { afterAll, describe, expect, it } from "vitest";
import { isDemoWorkspace, type Range } from "@/lib/analytics/range";
import { clearAccessToken, fetchMeRequest, loginRequest, setAccessToken } from "@/lib/api";
import {
  MONEY_8_DECIMALS_REGEX,
  getBreakdown,
  getSummary,
  getTimeseries,
  getUsageEvents,
} from "@/lib/api/analytics";

function requireLiveEnv(
  name: "KESTREL_LIVE_BASE_URL" | "KESTREL_LIVE_EMAIL" | "KESTREL_LIVE_PASSWORD",
): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `Missing required live contract environment variable: ${name}. Refusing to skip live check.`,
    );
  }
  return value;
}

describe("Live dashboard API contract check", () => {
  afterAll(() => {
    clearAccessToken();
  });

  it("validates summary, timeseries, breakdowns, and usage feed invariants across 24h, 7d, and 30d", async () => {
    const baseUrl = requireLiveEnv("KESTREL_LIVE_BASE_URL").replace(/\/+$/, "");
    const email = requireLiveEnv("KESTREL_LIVE_EMAIL");
    const password = requireLiveEnv("KESTREL_LIVE_PASSWORD");

    const configuredViteBase = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
    if (configuredViteBase && configuredViteBase !== baseUrl) {
      throw new Error(
        `VITE_API_BASE_URL (${configuredViteBase}) must match KESTREL_LIVE_BASE_URL (${baseUrl}).`,
      );
    }

    const tokenResp = await loginRequest({ email, password });
    expect(tokenResp.token_type.toLowerCase()).toBe("bearer");
    expect(tokenResp.access_token.length).toBeGreaterThan(20);
    setAccessToken(tokenResp.access_token);

    const me = await fetchMeRequest();
    expect(isDemoWorkspace(me.workspace.slug)).toBe(true);

    const ranges: Range[] = ["24h", "7d", "30d"];
    for (const range of ranges) {
      const [summary, timeseries, providers, models] = await Promise.all([
        getSummary(range),
        getTimeseries(range),
        getBreakdown(range, "provider", "requests", 50),
        getBreakdown(range, "model", "requests", 10),
      ]);

      expect(summary.current.priced_requests + summary.current.unpriced_requests).toBe(
        summary.current.requests,
      );
      expect(summary.previous.priced_requests + summary.previous.unpriced_requests).toBe(
        summary.previous.requests,
      );
      expect(MONEY_8_DECIMALS_REGEX.test(summary.current.estimated_cost_usd)).toBe(true);
      expect(MONEY_8_DECIMALS_REGEX.test(summary.previous.estimated_cost_usd)).toBe(true);

      const tsRequests = timeseries.points.reduce((acc, p) => acc + p.requests, 0);
      expect(tsRequests).toBe(summary.current.requests);

      if (range === "24h") {
        expect(timeseries.interval).toBe("hour");
        expect(timeseries.points.length).toBeGreaterThanOrEqual(24);
        expect(timeseries.points.length).toBeLessThanOrEqual(25);
      } else if (range === "7d") {
        expect(timeseries.interval).toBe("hour");
        expect(timeseries.points.length).toBeGreaterThanOrEqual(168);
        expect(timeseries.points.length).toBeLessThanOrEqual(169);
      } else {
        expect(timeseries.interval).toBe("day");
        expect(timeseries.points.length).toBeGreaterThanOrEqual(30);
        expect(timeseries.points.length).toBeLessThanOrEqual(31);
      }

      for (const pt of timeseries.points) {
        expect(MONEY_8_DECIMALS_REGEX.test(pt.estimated_cost_usd)).toBe(true);
      }

      const providerSum = providers.items.reduce((acc, item) => acc + item.requests, 0);
      expect(providerSum).toBe(summary.current.requests);
      expect(models.items.length).toBeGreaterThan(0);
      for (const item of [...providers.items, ...models.items]) {
        expect(MONEY_8_DECIMALS_REGEX.test(item.estimated_cost_usd)).toBe(true);
      }
    }

    const [allEvents, errorEvents] = await Promise.all([
      getUsageEvents({ limit: 10 }),
      getUsageEvents({ limit: 10, status: "error" }),
    ]);

    expect(allEvents.length).toBeGreaterThan(0);
    expect(errorEvents.length).toBeGreaterThan(0);
    for (const ev of errorEvents) {
      expect(ev.status).toBe("error");
    }
    for (const ev of [...allEvents, ...errorEvents]) {
      if (ev.estimated_cost_usd !== null) {
        expect(MONEY_8_DECIMALS_REGEX.test(ev.estimated_cost_usd)).toBe(true);
      }
    }
  });
});
