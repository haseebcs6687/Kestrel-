const PROVIDER_REGEX = /^[a-z0-9][a-z0-9._-]*$/;

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) {
      return true;
    }
  }
  return false;
}
const DECIMAL_INPUT_REGEX = /^\d+(?:\.\d+)?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const USD_SCALE = 100_000_000n;
const MAX_USD_PER_1M_SCALED = 100_000n * USD_SCALE;
const MIN_EFFECTIVE_DATE = "2000-01-01";
const MAX_FUTURE_EFFECTIVE_DAYS = 366;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Validate and trim an API key name (1..120 characters, no control chars). */
export function validateApiKeyName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "API key name is required." };
  }
  if (hasControlCharacters(trimmed)) {
    return { ok: false, error: "API key name must not contain control characters." };
  }
  if (trimmed.length > 120) {
    return { ok: false, error: "API key name must be 120 characters or fewer." };
  }
  return { ok: true, value: trimmed };
}

/** Normalize (trim + lowercase) and validate a provider identifier. */
export function validateProvider(raw: string): ValidationResult<string> {
  const normalized = raw.trim().toLowerCase();
  if (normalized.length === 0) {
    return { ok: false, error: "Provider is required." };
  }
  if (normalized.length > 64) {
    return { ok: false, error: "Provider must be 64 characters or fewer." };
  }
  if (!PROVIDER_REGEX.test(normalized)) {
    return {
      ok: false,
      error:
        "Provider must start with a lowercase letter or digit and use only a-z, 0-9, ., _, or -.",
    };
  }
  return { ok: true, value: normalized };
}

/** Validate and trim a model identifier (1..128 characters, no control chars). */
export function validateModelName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Model name is required." };
  }
  if (hasControlCharacters(trimmed)) {
    return { ok: false, error: "Model name must not contain control characters." };
  }
  if (trimmed.length > 128) {
    return { ok: false, error: "Model name must be 128 characters or fewer." };
  }
  return { ok: true, value: trimmed };
}

/**
 * Validate a decimal USD per 1M token rate (`0` to `100000`, up to 8 decimal places)
 * strictly using string/BigInt integer arithmetic (never binary floats).
 */
export function validateUsdPer1m(raw: string, fieldLabel = "Rate"): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: `${fieldLabel} is required.` };
  }
  if (!DECIMAL_INPUT_REGEX.test(trimmed)) {
    return {
      ok: false,
      error: `${fieldLabel} must be a plain non-negative decimal number (no exponents or symbols).`,
    };
  }
  const [intRaw = "0", fracRaw = ""] = trimmed.split(".");
  if (fracRaw.length > 8) {
    return { ok: false, error: `${fieldLabel} supports at most 8 decimal places.` };
  }
  const intPart = BigInt(intRaw);
  const fracPart = BigInt(fracRaw.padEnd(8, "0"));
  const scaled = intPart * USD_SCALE + fracPart;
  if (scaled < 0n || scaled > MAX_USD_PER_1M_SCALED) {
    return { ok: false, error: `${fieldLabel} must be between 0 and 100000.` };
  }
  const normalizedFrac = fracRaw.padEnd(8, "0");
  return { ok: true, value: `${intPart.toString()}.${normalizedFrac}` };
}

/** Parse an HTTP/HTTPS URL <= 2048 chars with no userinfo or control chars. */
function parseSafeHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 2048 || hasControlCharacters(trimmed)) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (!parsed.hostname || parsed.username !== "" || parsed.password !== "") {
    return null;
  }
  return parsed;
}

/** Return hostname for safe http/https URLs (without userinfo), otherwise null. */
export function extractSafeHttpHostname(raw: string): string | null {
  return parseSafeHttpUrl(raw)?.hostname ?? null;
}

/** Validate a pricing rule `source_url` (`http://` or `https://`, <= 2048 chars, no userinfo). */
export function validateSourceUrl(
  raw: string,
  fieldLabel = "Source URL",
): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: `${fieldLabel} is required.` };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: `${fieldLabel} must be 2048 characters or fewer.` };
  }
  if (hasControlCharacters(trimmed)) {
    return { ok: false, error: `${fieldLabel} must not contain control characters.` };
  }
  if (!parseSafeHttpUrl(trimmed)) {
    return {
      ok: false,
      error: `${fieldLabel} must be a valid http:// or https:// URL without embedded credentials.`,
    };
  }
  return { ok: true, value: trimmed };
}

/** Validate a provider connection display name (1..120 characters, no control chars). */
export function validateProviderConnectionName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Provider name is required." };
  }
  if (hasControlCharacters(trimmed)) {
    return { ok: false, error: "Provider name must not contain control characters." };
  }
  if (trimmed.length > 120) {
    return { ok: false, error: "Provider name must be 120 characters or fewer." };
  }
  return { ok: true, value: trimmed };
}

/** Validate provider base URL (`required` for openai_compatible, optional default for gemini/ollama). */
export function validateProviderBaseUrl(
  raw: string,
  required: boolean,
): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    if (required) {
      return { ok: false, error: "Base URL is required for OpenAI-compatible providers." };
    }
    return { ok: true, value: null };
  }
  return validateSourceUrl(trimmed, "Base URL");
}

/** Validate optional default model identifier (1..128 chars when non-empty). */
export function validateOptionalModelName(raw: string): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  return validateModelName(trimmed);
}

/** Compute UTC today (`YYYY-MM-DD`) plus optional offset in days. */
export function utcTodayIso(offsetDays = 0, now = new Date()): string {
  const utcMidnight = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays),
  );
  return utcMidnight.toISOString().slice(0, 10);
}

/** Validate an effective-from UTC date (`2000-01-01` through UTC today + 366 days). */
export function validateEffectiveFromDate(raw: string, now = new Date()): ValidationResult<string> {
  const trimmed = raw.trim();
  if (!ISO_DATE_REGEX.test(trimmed)) {
    return { ok: false, error: "Effective date must use YYYY-MM-DD format." };
  }
  const [yStr, mStr, dStr] = trimmed.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const roundTrip = new Date(Date.UTC(year, month - 1, day));
  if (
    roundTrip.getUTCFullYear() !== year ||
    roundTrip.getUTCMonth() !== month - 1 ||
    roundTrip.getUTCDate() !== day
  ) {
    return { ok: false, error: "Effective date is not a valid calendar date." };
  }
  const maxDate = utcTodayIso(MAX_FUTURE_EFFECTIVE_DAYS, now);
  if (trimmed < MIN_EFFECTIVE_DATE || trimmed > maxDate) {
    return {
      ok: false,
      error: `Effective date must be between ${MIN_EFFECTIVE_DATE} and ${maxDate}.`,
    };
  }
  return { ok: true, value: trimmed };
}

/** Validate and trim an alert rule name (1..120 printable characters). */
export function validateAlertRuleName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Rule name is required." };
  }
  if (hasControlCharacters(trimmed)) {
    return { ok: false, error: "Rule name must not contain control characters." };
  }
  if (trimmed.length > 120) {
    return { ok: false, error: "Rule name must be 120 characters or fewer." };
  }
  return { ok: true, value: trimmed };
}

/** Validate an alert threshold (`>= 0`, up to 8 decimals) without binary floats. */
export function validateAlertThreshold(raw: string): ValidationResult<string> {
  return validateUsdPer1m(raw, "Threshold");
}

/** Validate alert evaluation window in minutes (1..43200). */
export function validateAlertWindowMinutes(raw: string): ValidationResult<number> {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "Window minutes must be a positive whole number." };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 43200) {
    return { ok: false, error: "Window minutes must be between 1 and 43200." };
  }
  return { ok: true, value: parsed };
}

/** Validate optional provider scope identifier (lowercase trimmed, <= 64 chars). */
export function validateOptionalScopeProvider(raw: string): ValidationResult<string | null> {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (hasControlCharacters(trimmed)) {
    return { ok: false, error: "Scope provider must not contain control characters." };
  }
  if (trimmed.length > 64) {
    return { ok: false, error: "Scope provider must be 64 characters or fewer." };
  }
  return { ok: true, value: trimmed };
}

/** Validate an email address for user provisioning (trimmed, <= 320 chars, basic structure). */
export function validateUserEmail(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Email is required." };
  }
  if (hasControlCharacters(trimmed) || trimmed.length > 320) {
    return { ok: false, error: "Enter a valid email address (up to 320 characters)." };
  }
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0 || atIndex === trimmed.length - 1 || !trimmed.slice(atIndex + 1).includes(".")) {
    return { ok: false, error: "Enter a valid email address." };
  }
  return { ok: true, value: trimmed };
}

/** Validate user password policy matching backend Pydantic constraints (12..128 characters). */
export function validatePasswordMin12(raw: string, label = "Password"): ValidationResult<string> {
  if (raw.length < 12) {
    return { ok: false, error: `${label} must be at least 12 characters.` };
  }
  if (raw.length > 128) {
    return { ok: false, error: `${label} must be 128 characters or fewer.` };
  }
  return { ok: true, value: raw };
}

/** Validate optional audit action filter string (trimmed, <= 64 chars, no control chars). */
export function validateOptionalAuditAction(raw: string): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (hasControlCharacters(trimmed) || trimmed.length > 64) {
    return { ok: false, error: "Action filter must be 64 printable characters or fewer." };
  }
  return { ok: true, value: trimmed };
}
