import { describe, expect, it } from "vitest";
import { isDemoWorkspace, parseRange, rangeToParams } from "@/lib/analytics/range";
import { ApiError, SAFE_CONTRACT_ERROR_MESSAGE } from "@/lib/api";
import {
  parseBreakdownResponse,
  parseCostAnomaliesResponse,
  parseLatencyDistributionResponse,
  parseSummaryResponse,
  parseTimeseriesResponse,
  parseUsageEventsResponse,
} from "@/lib/api/analytics";
import {
  deltaFor,
  formatCompactNumber,
  formatInteger,
  formatMs,
  formatOptionalUsd,
  formatPercent,
  formatPercentagePoints,
  formatUsd,
  formatUtcBucketLabel,
  formatUtcDateTime,
  formatUtcTime,
  percentChange,
  usdStringToChartValue,
} from "@/lib/format";

describe("Range helper, demo workspace detection, formatters, and deltaFor policy", () => {
  it("parseRange accepts valid ranges and falls back to 24h", () => {
    expect(parseRange("24h")).toBe("24h");
    expect(parseRange("7d")).toBe("7d");
    expect(parseRange("30d")).toBe("30d");
    expect(parseRange("90d")).toBe("24h");
    expect(parseRange("")).toBe("24h");
    expect(parseRange(null)).toBe("24h");
    expect(parseRange(undefined)).toBe("24h");
    expect(parseRange("invalid")).toBe("24h");
  });

  it("rangeToParams floors to UTC minute, uses Z suffix, selects interval, and satisfies backend bounds", () => {
    const fixedNow = new Date("2026-12-05T14:37:42.789Z");

    const r24 = rangeToParams("24h", fixedNow);
    expect(r24).toEqual({
      from: "2026-12-04T14:37:00.000Z",
      to: "2026-12-05T14:37:00.000Z",
      interval: "hour",
    });

    const r7 = rangeToParams("7d", fixedNow);
    expect(r7).toEqual({
      from: "2026-11-28T14:37:00.000Z",
      to: "2026-12-05T14:37:00.000Z",
      interval: "hour",
    });

    const r30 = rangeToParams("30d", fixedNow);
    expect(r30).toEqual({
      from: "2026-11-05T14:37:00.000Z",
      to: "2026-12-05T14:37:00.000Z",
      interval: "day",
    });

    for (const p of [r24, r7, r30]) {
      expect(p.from.endsWith("Z")).toBe(true);
      expect(p.to.endsWith("Z")).toBe(true);
      const fromMs = Date.parse(p.from);
      const toMs = Date.parse(p.to);
      expect(fromMs).toBeLessThan(toMs);
      expect(toMs).toBeLessThanOrEqual(fixedNow.getTime());
      expect(toMs - fromMs).toBeLessThanOrEqual(92 * 86_400_000);
      if (p.interval === "hour") {
        expect(toMs - fromMs).toBeLessThanOrEqual(14 * 86_400_000);
      }
    }
  });

  it("isDemoWorkspace matches only slugs beginning with demo-", () => {
    expect(isDemoWorkspace("demo-kestrel")).toBe(true);
    expect(isDemoWorkspace("demo-")).toBe(true);
    expect(isDemoWorkspace("acme-demo")).toBe(false);
    expect(isDemoWorkspace("kestrel-labs")).toBe(false);
    expect(isDemoWorkspace(null)).toBe(false);
    expect(isDemoWorkspace(undefined)).toBe(false);
  });

  it("formatters handle edge values and fixed en-US output", () => {
    expect(formatCompactNumber(0)).toBe("0");
    expect(formatCompactNumber(999)).toBe("999");
    expect(formatCompactNumber(2_008)).toBe("2,008");
    expect(formatCompactNumber(13_993)).toBe("13,993");
    expect(formatCompactNumber(58_131)).toBe("58,131");
    expect(formatCompactNumber(999_999)).toBe("999,999");
    expect(formatCompactNumber(1_000_000)).toBe("1M");
    expect(formatCompactNumber(1_234_567)).toBe("1.2M");
    expect(formatCompactNumber(3_400_000)).toBe("3.4M");

    expect(formatInteger(0)).toBe("0");
    expect(formatInteger(999)).toBe("999");
    expect(formatInteger(1000)).toBe("1,000");
    expect(formatInteger(1_234_567)).toBe("1,234,567");

    expect(formatMs(0)).toBe("0 ms");
    expect(formatMs(999)).toBe("999 ms");
    expect(formatMs(1000)).toBe("1.00 s");
    expect(formatMs(1_234_567)).toBe("1,234.57 s");
    expect(formatMs(null)).toBe("—");

    expect(formatPercent(0.025, 2)).toBe("2.50%");
    expect(formatPercent(null, 2)).toBe("—");
    expect(formatPercentagePoints(0.015, 2)).toBe("1.50 pp");

    expect(formatUsd("0.00000000")).toBe("$0.00");
    expect(formatUsd("0.00009000")).toBe("<$0.0001");
    expect(formatUsd("0.00090000")).toBe("$0.0009");
    expect(formatUsd("12.50000000")).toBe("$12.50");
    expect(formatUsd("1234.56780000")).toBe("$1,234.57");
    expect(formatOptionalUsd(null)).toBe("—");
    expect(formatOptionalUsd("0.00090000")).toBe("$0.0009");
    expect(usdStringToChartValue("12.50000000")).toBe(12.5);

    expect(() => formatUsd("12.5")).toThrow(ApiError);
    expect(() => formatUsd("-1.00000000")).toThrow(ApiError);
    expect(() => formatUsd("not-money")).toThrow(ApiError);
    expect(() => usdStringToChartValue("12.5")).toThrow(ApiError);

    expect(formatUtcTime("2026-12-05T09:05:03Z")).toBe("09:05:03 UTC");
    expect(formatUtcDateTime("2026-12-05T09:05:03Z")).toBe("2026-12-05 09:05:03 UTC");
    expect(formatUtcBucketLabel("2026-12-01T13:00:00Z", "hour")).toBe("13:00");
    expect(formatUtcBucketLabel("2026-12-01T13:00:00Z", "hour", true)).toBe("Dec 1 13:00");
    expect(formatUtcBucketLabel("2026-11-06T00:00:00Z", "day")).toBe("Nov 6");
  });

  it("percentChange and deltaFor implement polarity, New, zero, percentage points, and coverage rules", () => {
    expect(percentChange(150, 0)).toBeNull();
    expect(percentChange(150, 100)).toBeCloseTo(0.5);

    expect(deltaFor("requests", 0, 0)).toEqual({ kind: "none" });
    expect(deltaFor("requests", 25, 0)).toEqual({
      kind: "new",
      value: "New",
      direction: "flat",
      polarity: "neutral",
    });

    expect(deltaFor("requests", 150, 100)).toEqual({
      kind: "value",
      value: "50.0%",
      direction: "up",
      polarity: "neutral",
    });
    expect(deltaFor("tokens", 800, 1000)).toEqual({
      kind: "value",
      value: "20.0%",
      direction: "down",
      polarity: "neutral",
    });

    expect(deltaFor("error_rate", 0.03, 0.01)).toEqual({
      kind: "value",
      value: "2.00 pp",
      direction: "up",
      polarity: "lower_is_better",
    });
    expect(deltaFor("latency", 200, 250)).toEqual({
      kind: "value",
      value: "20.0%",
      direction: "down",
      polarity: "lower_is_better",
    });

    // Coverage drift > 10 pp or null -> Not comparable
    expect(deltaFor("cost", 12, 10, { current: 0.9, previous: 0.79 })).toEqual({
      kind: "not_comparable",
      label: "Not comparable",
      reason: "price coverage changed",
    });
    expect(deltaFor("cost", 12, 10, { current: null, previous: 1 })).toEqual({
      kind: "not_comparable",
      label: "Not comparable",
      reason: "price coverage changed",
    });
    // Exactly 10 pp (0.9 vs 0.8) stays comparable without IEEE-754 float drift
    expect(deltaFor("cost", 12, 10, { current: 0.9, previous: 0.8 })).toEqual({
      kind: "value",
      value: "20.0%",
      direction: "up",
      polarity: "lower_is_better",
    });
    // Zero previous requests -> "New" even for cost where previous coverage is null
    expect(deltaFor("cost", 12, 0, { current: 0.9, previous: null, previousRequests: 0 })).toEqual({
      kind: "new",
      value: "New",
      direction: "flat",
      polarity: "neutral",
    });
    // Non-zero previous requests with coverage drift > 10 pp -> "Not comparable"
    expect(deltaFor("cost", 12, 0, { current: 0.9, previous: 0, previousRequests: 100 })).toEqual({
      kind: "not_comparable",
      label: "Not comparable",
      reason: "price coverage changed",
    });
  });
});

describe("Analytics runtime contract validators", () => {
  const validSummary = {
    period: { from: "2026-12-04T00:00:00Z", to: "2026-12-05T00:00:00Z" },
    current: {
      requests: 120,
      errors: 6,
      error_rate: 0.05,
      input_tokens: 10000,
      output_tokens: 2000,
      total_tokens: 12000,
      measured_total_tokens: 9000,
      estimated_total_tokens: 3000,
      estimated_cost_usd: "1.23450000",
      priced_requests: 110,
      unpriced_requests: 10,
      cost_coverage: 0.9167,
      avg_latency_ms: 210.4,
      p50_latency_ms: 180.0,
      p95_latency_ms: 420.5,
      p99_latency_ms: 610.2,
    },
    previous: {
      requests: 100,
      errors: 4,
      error_rate: 0.04,
      input_tokens: 8000,
      output_tokens: 1500,
      total_tokens: 9500,
      measured_total_tokens: 7500,
      estimated_total_tokens: 2000,
      estimated_cost_usd: "1.00000000",
      priced_requests: 95,
      unpriced_requests: 5,
      cost_coverage: 0.95,
      avg_latency_ms: 200.0,
      p50_latency_ms: 170.0,
      p95_latency_ms: 400.0,
      p99_latency_ms: 590.0,
    },
    filters: { provider: null, model: null, app_name: null },
  };

  it("accepts valid responses matching backend schemas", () => {
    expect(parseSummaryResponse(validSummary).current.requests).toBe(120);

    const validTs = parseTimeseriesResponse({
      interval: "hour",
      points: [
        {
          bucket_start: "2026-12-05T10:00:00Z",
          partial: true,
          requests: 10,
          errors: 1,
          error_rate: 0.1,
          input_tokens: 500,
          output_tokens: 100,
          total_tokens: 600,
          estimated_cost_usd: "0.01200000",
          priced_requests: 10,
          avg_latency_ms: 150.2,
          p50_latency_ms: 140.0,
          p95_latency_ms: 250.0,
          p99_latency_ms: 300.0,
        },
      ],
    });
    expect(validTs.interval).toBe("hour");

    const validBd = parseBreakdownResponse({
      by: "provider",
      total_groups: 1,
      items: [
        {
          provider: "openai",
          model: null,
          app_name: null,
          requests: 120,
          errors: 6,
          error_rate: 0.05,
          total_tokens: 12000,
          estimated_cost_usd: "1.23450000",
          priced_requests: 110,
          avg_latency_ms: 210.4,
          p50_latency_ms: 180.0,
          p95_latency_ms: 420.5,
          share_of_requests: 1.0,
        },
      ],
    });
    expect(validBd.total_groups).toBe(1);

    const validEvents = parseUsageEventsResponse([
      {
        id: 1,
        occurred_at: "2026-12-05T10:00:00Z",
        received_at: "2026-12-05T10:00:01Z",
        app_name: "demo-chat",
        provider: "openai",
        model: "gpt-4o-mini",
        input_tokens: 100,
        output_tokens: 50,
        total_tokens: 150,
        token_source: "reported",
        latency_ms: 185,
        status: "success",
        error_type: null,
        input_price_per_1m_usd: "0.15000000",
        output_price_per_1m_usd: "0.60000000",
        estimated_cost_usd: "0.00004500",
        cost_basis: "list_price",
      },
    ]);
    expect(validEvents).toHaveLength(1);

    const validDist = parseLatencyDistributionResponse({
      unit: "ms",
      successful_requests: 25,
      buckets: [
        { lower_ms: 0, upper_ms: 100, count: 10 },
        { lower_ms: 100, upper_ms: 250, count: 12 },
        { lower_ms: 10000, upper_ms: null, count: 3 },
      ],
    });
    expect(validDist.successful_requests).toBe(25);
    expect(validDist.buckets).toHaveLength(3);

    const validAnomalies = parseCostAnomaliesResponse({
      parameters: { factor: 3.0, min_cost_usd: "0.01000000", baseline_days: 7 },
      note: "Costs are estimates at list price",
      unpriced_requests: 4,
      anomalies: [
        {
          day: "2026-12-03",
          app_name: "demo-chatbot",
          cost_usd: "12.50000000",
          baseline_usd: "2.00000000",
          ratio: 6.25,
          requests: 420,
        },
      ],
    });
    expect(validAnomalies.anomalies[0]?.cost_usd).toBe("12.50000000");
  });

  it("rejects malformed payloads with safe contract error and no response leakage", () => {
    const assertSafeContractError = (fn: () => unknown, sentinel: string) => {
      try {
        fn();
        throw new Error("Expected contract validation failure");
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError);
        const apiErr = err as ApiError;
        expect(apiErr.kind).toBe("contract");
        expect(apiErr.message).toBe(SAFE_CONTRACT_ERROR_MESSAGE);
        expect(apiErr.message).not.toContain(sentinel);
      }
    };

    // Missing required key
    const missingKey = structuredClone(validSummary) as Record<string, unknown>;
    delete missingKey.previous;
    assertSafeContractError(() => parseSummaryResponse(missingKey), "previous");

    // Money format wrong ("12.5")
    const badMoney = structuredClone(validSummary);
    badMoney.current.estimated_cost_usd = "12.5";
    assertSafeContractError(() => parseSummaryResponse(badMoney), "12.5");

    // Negative count
    const negativeCount = structuredClone(validSummary);
    negativeCount.current.requests = -1;
    assertSafeContractError(() => parseSummaryResponse(negativeCount), "-1");

    // Unknown timeseries interval
    assertSafeContractError(
      () => parseTimeseriesResponse({ interval: "week_secret_marker", points: [] }),
      "week_secret_marker",
    );

    // Wrong breakdown by literal
    assertSafeContractError(
      () => parseBreakdownResponse({ by: "workspace_secret", total_groups: 0, items: [] }),
      "workspace_secret",
    );

    // Non-array usage events with sentinel string
    assertSafeContractError(
      () => parseUsageEventsResponse({ secret_server_blob: "LEAK_ME" }),
      "LEAK_ME",
    );

    // Invalid latency-distribution unit or negative count
    assertSafeContractError(
      () => parseLatencyDistributionResponse({ unit: "sec", successful_requests: 0, buckets: [] }),
      "sec",
    );

    // Invalid cost-anomalies money precision
    assertSafeContractError(
      () =>
        parseCostAnomaliesResponse({
          parameters: { factor: 3, min_cost_usd: "0.01", baseline_days: 7 },
          note: "Costs are estimates at list price",
          unpriced_requests: 0,
          anomalies: [],
        }),
      "0.01",
    );
  });
});
