import { MONEY_8_DECIMALS_REGEX } from "@/lib/api/analytics/validators";
import { ApiError, SAFE_CONTRACT_ERROR_MESSAGE } from "@/lib/api/errors";

const compactFormatter = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const integerFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

const secondsFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const usdSmallFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

const usdStandardFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCompactNumber(value: number): string {
  if (Math.abs(value) < 1_000_000) {
    return formatInteger(value);
  }
  return compactFormatter.format(value);
}

export function formatInteger(value: number): string {
  return integerFormatter.format(Math.trunc(value));
}

export function formatMs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  if (value < 1000) {
    const rounded = Math.round(value);
    if (rounded < 1000) {
      return `${integerFormatter.format(rounded)} ms`;
    }
  }
  return `${secondsFormatter.format(value / 1000)} s`;
}

export function formatPercent(ratio: number | null, decimals = 2): string {
  if (ratio === null || !Number.isFinite(ratio)) {
    return "—";
  }
  const pct = ratio * 100;
  return `${pct.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

export function formatPercentagePoints(deltaRatio: number, decimals = 2): string {
  const pp = Math.abs(deltaRatio) * 100;
  return `${pp.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} pp`;
}

/**
 * Format an 8-decimal plain USD string (`^\d+\.\d{8}$`) for display.
 * Note: Number() is used strictly here for presentation and never for arithmetic.
 */
export function formatUsd(raw: string): string {
  if (!MONEY_8_DECIMALS_REGEX.test(raw)) {
    throw new ApiError({
      status: null,
      kind: "contract",
      message: SAFE_CONTRACT_ERROR_MESSAGE,
    });
  }
  if (/^0+\.0{8}$/.test(raw)) {
    return "$0.00";
  }

  // Display-only conversion; monetary math happens solely on the backend in Decimal/NUMERIC.
  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) {
    throw new ApiError({
      status: null,
      kind: "contract",
      message: SAFE_CONTRACT_ERROR_MESSAGE,
    });
  }
  if (numeric < 0.0001) {
    return "<$0.0001";
  }
  if (numeric < 1) {
    return `$${usdSmallFormatter.format(numeric)}`;
  }
  return `$${usdStandardFormatter.format(numeric)}`;
}

/** Format an optional 8-decimal USD string, rendering "—" when null. */
export function formatOptionalUsd(raw: string | null): string {
  return raw === null ? "—" : formatUsd(raw);
}

/**
 * Convert a validated 8-decimal USD string into a numeric value strictly for chart plotting.
 * Displayed currency values must still come directly from `formatUsd(raw)`.
 */
export function usdStringToChartValue(raw: string): number {
  if (!MONEY_8_DECIMALS_REGEX.test(raw)) {
    throw new ApiError({
      status: null,
      kind: "contract",
      message: SAFE_CONTRACT_ERROR_MESSAGE,
    });
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new ApiError({
      status: null,
      kind: "contract",
      message: SAFE_CONTRACT_ERROR_MESSAGE,
    });
  }
  return value;
}

/**
 * Format an 8-decimal plain USD string (`^\d+\.\d{8}$`) as a per-1M token rate
 * using pure string grouping (zero floating-point arithmetic), keeping 2..8 decimals.
 */
export function formatPricePer1M(raw: string): string {
  if (!MONEY_8_DECIMALS_REGEX.test(raw)) {
    throw new ApiError({
      status: null,
      kind: "contract",
      message: SAFE_CONTRACT_ERROR_MESSAGE,
    });
  }
  const [intRaw = "0", fracRaw = "00000000"] = raw.split(".");
  const normalizedInt = intRaw.replace(/^0+(?=\d)/, "");
  const groupedInt = normalizedInt.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const trimmedFrac = fracRaw.replace(/0+$/, "");
  const displayFrac = trimmedFrac.length >= 2 ? trimmedFrac : trimmedFrac.padEnd(2, "0");
  return `$${groupedInt}.${displayFrac}`;
}
