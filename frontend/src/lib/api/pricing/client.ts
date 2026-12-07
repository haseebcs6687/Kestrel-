import { apiFetch } from "@/lib/api/client";
import {
  parseBackfillResponse,
  parsePriceRead,
  parsePriceReadList,
  parseUnpricedModelList,
} from "@/lib/api/pricing/validators";
import type {
  BackfillRequest,
  BackfillResponse,
  CreatePriceRequest,
  PriceRead,
  UnpricedModelRead,
} from "@/lib/types";

export interface ListPricesOptions {
  limit?: number;
  offset?: number;
  provider?: string;
  model?: string;
  signal?: AbortSignal;
}

export async function listPrices(options: ListPricesOptions = {}): Promise<PriceRead[]> {
  const limit = Math.max(1, Math.min(200, Math.trunc(options.limit ?? 100)));
  const params = new URLSearchParams({ limit: String(limit) });
  if (options.offset !== undefined && Number.isFinite(options.offset) && options.offset >= 0) {
    params.set("offset", String(Math.trunc(options.offset)));
  }
  if (options.provider && options.provider.trim().length > 0) {
    params.set("provider", options.provider.trim());
  }
  if (options.model && options.model.trim().length > 0) {
    params.set("model", options.model.trim());
  }
  const raw = await apiFetch<unknown>(`/api/v1/pricing/models?${params.toString()}`, {
    signal: options.signal,
  });
  return parsePriceReadList(raw);
}

export async function createPrice(payload: CreatePriceRequest): Promise<PriceRead> {
  const raw = await apiFetch<unknown>("/api/v1/pricing/models", {
    method: "POST",
    body: payload,
  });
  return parsePriceRead(raw);
}

export async function listUnpriced(days = 90, signal?: AbortSignal): Promise<UnpricedModelRead[]> {
  const safeDays = Math.max(1, Math.min(365, Math.trunc(days)));
  const params = new URLSearchParams({ days: String(safeDays) });
  const raw = await apiFetch<unknown>(`/api/v1/pricing/unpriced?${params.toString()}`, {
    signal,
  });
  return parseUnpricedModelList(raw);
}

export async function backfillPrices(payload: BackfillRequest = {}): Promise<BackfillResponse> {
  const body: BackfillRequest = {};
  if (payload.provider !== undefined && payload.provider !== null) {
    body.provider = payload.provider;
  }
  if (payload.model !== undefined && payload.model !== null) {
    body.model = payload.model;
  }
  if (payload.from_date !== undefined && payload.from_date !== null) {
    body.from_date = payload.from_date;
  }
  if (payload.to_date !== undefined && payload.to_date !== null) {
    body.to_date = payload.to_date;
  }

  const raw = await apiFetch<unknown>("/api/v1/pricing/backfill", {
    method: "POST",
    body,
  });
  return parseBackfillResponse(raw);
}
