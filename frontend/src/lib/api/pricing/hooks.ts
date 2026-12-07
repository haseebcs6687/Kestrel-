import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/errors";
import {
  backfillPrices,
  createPrice,
  listPrices,
  listUnpriced,
  type ListPricesOptions,
} from "@/lib/api/pricing/client";
import type { BackfillRequest, CreatePriceRequest } from "@/lib/types";

export const pricingQueryKeys = {
  modelsRoot: () => ["pricing", "models"] as const,
  models: (options: Omit<ListPricesOptions, "signal"> = {}) =>
    ["pricing", "models", { limit: options.limit ?? 100, offset: options.offset ?? 0 }] as const,
  unpricedRoot: () => ["pricing", "unpriced"] as const,
  unpriced: (days = 90) => ["pricing", "unpriced", { days }] as const,
};

function shouldRetryPricingQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.kind === "contract") return false;
    if (
      error.kind === "http" &&
      error.status !== null &&
      error.status >= 400 &&
      error.status < 500
    ) {
      return false;
    }
  }
  return failureCount < 1;
}

export function usePrices(options: Omit<ListPricesOptions, "signal"> = {}, enabled = true) {
  return useQuery({
    queryKey: pricingQueryKeys.models(options),
    queryFn: ({ signal }) => listPrices({ ...options, signal }),
    enabled,
    staleTime: 30_000,
    retry: shouldRetryPricingQuery,
  });
}

export function useUnpricedModels(days = 90, enabled = true) {
  return useQuery({
    queryKey: pricingQueryKeys.unpriced(days),
    queryFn: ({ signal }) => listUnpriced(days, signal),
    enabled,
    staleTime: 30_000,
    retry: shouldRetryPricingQuery,
  });
}

export function useCreatePrice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreatePriceRequest) => createPrice(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingQueryKeys.modelsRoot() });
      void queryClient.invalidateQueries({ queryKey: pricingQueryKeys.unpricedRoot() });
    },
  });
}

export function useBackfillPrices() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BackfillRequest = {}) => backfillPrices(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingQueryKeys.unpricedRoot() });
      void queryClient.invalidateQueries({ queryKey: pricingQueryKeys.modelsRoot() });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      void queryClient.invalidateQueries({ queryKey: ["usage"] });
    },
  });
}
