export type ApiErrorKind = "network" | "http" | "contract";

export class ApiError extends Error {
  readonly status: number | null;
  readonly kind: ApiErrorKind;
  readonly fieldErrors: Record<string, string>;

  constructor(options: {
    status: number | null;
    kind: ApiErrorKind;
    message: string;
    fieldErrors?: Record<string, string>;
  }) {
    super(options.message);
    this.name = "ApiError";
    this.status = options.status;
    this.kind = options.kind;
    this.fieldErrors = options.fieldErrors ?? {};
  }
}

export class RefreshUnavailableError extends Error {
  constructor(message = "Can't reach the server. Check your connection and try again.") {
    super(message);
    this.name = "RefreshUnavailableError";
  }
}

export const SAFE_NETWORK_ERROR_MESSAGE =
  "Can't reach the server. Check your connection and try again.";
export const SAFE_SERVER_ERROR_MESSAGE = "Something went wrong on our side. Please try again.";
export const SAFE_CONTRACT_ERROR_MESSAGE = "Unexpected response from the server.";
