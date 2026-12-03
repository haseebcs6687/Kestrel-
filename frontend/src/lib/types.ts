/**
 * Frontend API contract types mirrored manually from FastAPI backend Pydantic schemas.
 * (Generating these directly from OpenAPI is a planned later improvement.)
 *
 * Backend source mappings:
 * - LoginRequest, RegisterRequest, TokenResponse, UserRead, WorkspaceRead, MeResponse:
 *   backend/app/modules/auth/schemas.py
 * - Role values ("admin" | "viewer"):
 *   backend/app/modules/auth/models.py
 * - Auth endpoints (/api/v1/auth/register, /login, /refresh, /logout, /me) & CSRF header:
 *   backend/app/modules/auth/router.py, backend/app/core/config.py
 * - Sanitized HTTP 422 detail shape ({ detail: [{ type, loc, msg }] }):
 *   backend/app/main.py
 */

/** backend/app/modules/auth/models.py -> Role */
export type UserRole = "admin" | "viewer" | (string & {});

/** backend/app/modules/auth/schemas.py -> LoginRequest */
export interface LoginRequest {
  email: string;
  password: string;
}

/** backend/app/modules/auth/schemas.py -> RegisterRequest */
export interface RegisterRequest {
  email: string;
  password: string;
  workspace_name: string;
}

/** backend/app/modules/auth/schemas.py -> TokenResponse */
export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

/** backend/app/modules/auth/schemas.py -> UserRead */
export interface UserRead {
  id: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  workspace_id: string;
  created_at: string;
  last_login_at: string | null;
}

/** backend/app/modules/auth/schemas.py -> WorkspaceRead */
export interface WorkspaceRead {
  id: string;
  name: string;
  slug: string;
}

/** backend/app/modules/auth/schemas.py -> MeResponse */
export interface MeResponse extends UserRead {
  workspace: WorkspaceRead;
}

/** backend/app/main.py -> validation_exception_handler */
export interface ValidationErrorDetailItem {
  type: string;
  loc: Array<string | number>;
  msg: string;
}

/** backend/app/modules/auth/router.py & backend/app/main.py */
export interface ApiErrorBody {
  detail?: string | ValidationErrorDetailItem[];
}
