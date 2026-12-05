import { ApiError, SAFE_SERVER_ERROR_MESSAGE } from "@/lib/api";

export function getSafeDashboardErrorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : SAFE_SERVER_ERROR_MESSAGE;
}
