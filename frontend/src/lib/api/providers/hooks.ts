import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/errors";
import {
  createProvider,
  deleteProvider,
  listProviderHealth,
  listProviders,
  runProviderCheck,
  updateProvider,
} from "@/lib/api/providers/client";
import type { CreateProviderRequest, UpdateProviderRequest } from "@/lib/types";

export const providerQueryKeys = {
  all: () => ["providers"] as const,
  list: () => ["providers", "list"] as const,
  health: (providerId: string, limit = 20) => ["providers", "health", providerId, limit] as const,
};

function shouldRetryProviderQuery(failureCount: number, error: unknown): boolean {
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

export function useProviders(enabled = true) {
  return useQuery({
    queryKey: providerQueryKeys.list(),
    queryFn: ({ signal }) => listProviders(signal),
    enabled,
    staleTime: 30_000,
    retry: shouldRetryProviderQuery,
  });
}

export function useProviderHealth(providerId: string | null, limit = 20, enabled = true) {
  return useQuery({
    queryKey: providerQueryKeys.health(providerId ?? "", limit),
    queryFn: ({ signal }) => listProviderHealth(providerId ?? "", limit, signal),
    enabled: enabled && Boolean(providerId),
    staleTime: 15_000,
    retry: shouldRetryProviderQuery,
  });
}

export function useCreateProvider() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateProviderRequest) => createProvider(payload),
    // Never retain submitted plaintext provider credentials in the mutation cache.
    gcTime: 0,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: providerQueryKeys.all() });
    },
  });
}

export function useUpdateProvider() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ providerId, payload }: { providerId: string; payload: UpdateProviderRequest }) =>
      updateProvider(providerId, payload),
    // Never retain rotated plaintext provider credentials in the mutation cache.
    gcTime: 0,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: providerQueryKeys.all() });
    },
  });
}

export function useDeleteProvider() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (providerId: string) => deleteProvider(providerId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: providerQueryKeys.all() });
    },
  });
}

export function useRunProviderCheck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (providerId: string) => runProviderCheck(providerId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: providerQueryKeys.all() });
    },
  });
}
