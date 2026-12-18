import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/errors";
import {
  createUser,
  listUsers,
  resetUserPassword,
  updateUser,
  type ListUsersParams,
} from "@/lib/api/users/client";
import type { CreateUserRequest, SetPasswordRequest, UpdateUserRequest } from "@/lib/types";

export const userQueryKeys = {
  all: () => ["users"] as const,
  list: (params: ListUsersParams = {}) => ["users", "list", params] as const,
};

function shouldRetryUserQuery(failureCount: number, error: unknown): boolean {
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

export function useUsers(params: ListUsersParams = {}, enabled = true) {
  return useQuery({
    queryKey: userQueryKeys.list(params),
    queryFn: ({ signal }) => listUsers(params, signal),
    enabled,
    staleTime: 30_000,
    retry: shouldRetryUserQuery,
  });
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateUserRequest) => createUser(payload),
    // Never retain submitted user passwords in the mutation cache.
    gcTime: 0,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: userQueryKeys.all() });
    },
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, payload }: { userId: string; payload: UpdateUserRequest }) =>
      updateUser(userId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: userQueryKeys.all() });
    },
  });
}

export function useResetUserPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, payload }: { userId: string; payload: SetPasswordRequest }) =>
      resetUserPassword(userId, payload),
    // Never retain reset passwords in the mutation cache.
    gcTime: 0,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: userQueryKeys.all() });
    },
  });
}
