import {
  asBoolean,
  asIsoDateString,
  asIsoTimestampString,
  asMoneyString,
  asNonEmptyString,
  asNonNegativeInt,
  asNullableString,
  asRecord,
  throwContractError,
} from "@/lib/api/contract";
import type { BackfillResponse, PriceRead, UnpricedModelRead } from "@/lib/types";

export function parsePriceRead(raw: unknown): PriceRead {
  const obj = asRecord(raw);
  return {
    id: asNonEmptyString(obj.id),
    provider: asNonEmptyString(obj.provider),
    model: asNonEmptyString(obj.model),
    input_per_1m_usd: asMoneyString(obj.input_per_1m_usd),
    output_per_1m_usd: asMoneyString(obj.output_per_1m_usd),
    source_url: asNonEmptyString(obj.source_url),
    effective_from: asIsoDateString(obj.effective_from),
    created_by_user_id: asNullableString(obj.created_by_user_id),
    created_at: asIsoTimestampString(obj.created_at),
  };
}

export function parsePriceReadList(raw: unknown): PriceRead[] {
  if (!Array.isArray(raw)) {
    throwContractError();
  }
  return raw.map(parsePriceRead);
}

export function parseUnpricedModelItem(raw: unknown): UnpricedModelRead {
  const obj = asRecord(raw);
  return {
    provider: asNonEmptyString(obj.provider),
    model: asNonEmptyString(obj.model),
    event_count: asNonNegativeInt(obj.event_count),
    first_seen_at: asIsoTimestampString(obj.first_seen_at),
    last_seen_at: asIsoTimestampString(obj.last_seen_at),
  };
}

export function parseUnpricedModelList(raw: unknown): UnpricedModelRead[] {
  if (!Array.isArray(raw)) {
    throwContractError();
  }
  return raw.map(parseUnpricedModelItem);
}

export function parseBackfillResponse(raw: unknown): BackfillResponse {
  const obj = asRecord(raw);
  return {
    updated: asNonNegativeInt(obj.updated),
    skipped: asNonNegativeInt(obj.skipped),
    more_available: asBoolean(obj.more_available),
  };
}
