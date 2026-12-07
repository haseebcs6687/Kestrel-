import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createApiKey, listApiKeys, revokeApiKey } from "@/lib/api/apiKeys/client";
import { ApiError } from "@/lib/api/errors";
import type { CreateApiKeyRequest } from "@/lib/types";

export const apiKeysQueryKeys = {
  all: () => ["api-keys"] as const,
};

function shouldRetryApiKeysQuery(failureCount: number, error: unknown): boolean {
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

export function useApiKeys(enabled = true) {
  return useQuery({
    queryKey: apiKeysQueryKeys.all(),
    queryFn: ({ signal }) => listApiKeys(signal),
    enabled,
    staleTime: 0,
    gcTime: 60_000,
    retry: shouldRetryApiKeysQuery,
  });
}

export function useCreateApiKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateApiKeyRequest) => createApiKey(payload),
    gcTime: 0,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: apiKeysQueryKeys.all() });
    },
  });
}

export function useRevokeApiKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (keyId: string) => revokeApiKey(keyId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: apiKeysQueryKeys.all() });
    },
  });
}
