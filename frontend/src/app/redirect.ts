const DEFAULT_REDIRECT = "/dashboard";

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isSafeRelativeCandidate(value: string): boolean {
  if (!value.startsWith("/")) return false;
  if (value.startsWith("//")) return false;
  if (value.includes("\\")) return false;
  if (value.includes("://")) return false;
  if (hasControlChars(value)) return false;
  return true;
}

export function safeNextPath(raw: unknown): string {
  if (typeof raw !== "string") return DEFAULT_REDIRECT;
  const trimmed = raw.trim();
  if (!trimmed || !isSafeRelativeCandidate(trimmed)) {
    return DEFAULT_REDIRECT;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return DEFAULT_REDIRECT;
  }

  if (!isSafeRelativeCandidate(decoded)) {
    return DEFAULT_REDIRECT;
  }

  return trimmed;
}
