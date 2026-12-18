import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { parseUserList, parseUserRead } from "@/lib/api/users/validators";
import type {
  CreateUserRequest,
  SetPasswordRequest,
  UpdateUserRequest,
  UserRead,
} from "@/lib/types";

function requireUserId(rawId: string): string {
  const trimmed = rawId.trim();
  if (trimmed.length === 0) {
    throw new ApiError({
      status: null,
      kind: "http",
      message: "Invalid user identifier.",
    });
  }
  return encodeURIComponent(trimmed);
}

export interface ListUsersParams {
  limit?: number;
  offset?: number;
}

export async function listUsers(
  params: ListUsersParams = {},
  signal?: AbortSignal,
): Promise<UserRead[]> {
  const search = new URLSearchParams();
  if (typeof params.limit === "number") {
    search.set("limit", String(params.limit));
  }
  if (typeof params.offset === "number") {
    search.set("offset", String(params.offset));
  }
  const qs = search.toString();
  const path = qs ? `/api/v1/users?${qs}` : "/api/v1/users";
  const raw = await apiFetch<unknown>(path, {
    cache: "no-store",
    signal,
  });
  return parseUserList(raw);
}

export async function createUser(payload: CreateUserRequest): Promise<UserRead> {
  const raw = await apiFetch<unknown>("/api/v1/users", {
    method: "POST",
    body: payload,
    cache: "no-store",
  });
  return parseUserRead(raw);
}

export async function updateUser(userId: string, payload: UpdateUserRequest): Promise<UserRead> {
  const idPart = requireUserId(userId);
  const raw = await apiFetch<unknown>(`/api/v1/users/${idPart}`, {
    method: "PATCH",
    body: payload,
    cache: "no-store",
  });
  return parseUserRead(raw);
}

export async function resetUserPassword(
  userId: string,
  payload: SetPasswordRequest,
): Promise<void> {
  const idPart = requireUserId(userId);
  await apiFetch<void>(`/api/v1/users/${idPart}/password`, {
    method: "PUT",
    body: payload,
    cache: "no-store",
  });
}
