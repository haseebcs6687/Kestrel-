import { ApiError, SAFE_CONTRACT_ERROR_MESSAGE } from "@/lib/api/errors";

export const MONEY_8_DECIMALS_REGEX = /^\d+\.\d{8}$/;
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/** Throw a safe contract error without leaking raw server response fragments. */
export function throwContractError(): never {
  throw new ApiError({
    status: null,
    kind: "contract",
    message: SAFE_CONTRACT_ERROR_MESSAGE,
  });
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throwContractError();
  }
  return value as Record<string, unknown>;
}

export function asString(value: unknown): string {
  if (typeof value !== "string") {
    throwContractError();
  }
  return value;
}

export function asNonEmptyString(value: unknown): string {
  const raw = asString(value);
  if (raw.trim().length === 0) {
    throwContractError();
  }
  return raw;
}

export function asIsoTimestampString(value: unknown): string {
  const raw = asString(value);
  if (raw.length === 0 || Number.isNaN(Date.parse(raw))) {
    throwContractError();
  }
  return raw;
}

export function asNullableIsoTimestampString(value: unknown): string | null {
  if (value === null) return null;
  return asIsoTimestampString(value);
}

export function asIsoDateString(value: unknown): string {
  const raw = asString(value);
  if (!ISO_DATE_REGEX.test(raw)) {
    throwContractError();
  }
  return raw;
}

export function asNullableString(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value === "string") return value;
  throwContractError();
}

export function asBoolean(value: unknown): boolean {
  if (typeof value !== "boolean") {
    throwContractError();
  }
  return value;
}

export function asNonNegativeInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throwContractError();
  }
  return value;
}

export function asFiniteNumber(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throwContractError();
  }
  return value;
}

export function asNullableFiniteNumber(value: unknown): number | null {
  if (value === null) return null;
  return asFiniteNumber(value);
}

export function asMoneyString(value: unknown): string {
  const raw = asString(value);
  if (!MONEY_8_DECIMALS_REGEX.test(raw)) {
    throwContractError();
  }
  return raw;
}

export function asNullableMoneyString(value: unknown): string | null {
  if (value === null) return null;
  return asMoneyString(value);
}
