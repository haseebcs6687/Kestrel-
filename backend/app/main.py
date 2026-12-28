"""Application entry point and factory function for Kestrel AI Control Center."""

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.core.config import Settings, get_settings
from app.core.logging import setup_logging
from app.core.middleware import RequestIdAndLoggingMiddleware
from app.modules.alerts.router import router as alerts_router
from app.modules.alerts.service import AlertNotFoundError, AlertRuleNotFoundError
from app.modules.analytics.queries import AnalyticsTimeout
from app.modules.analytics.router import router as analytics_router
from app.modules.api_keys.router import router as api_keys_router
from app.modules.api_keys.service import ApiKeyLimitError, ApiKeyNotFound
from app.modules.audit.router import router as audit_router
from app.modules.auth.limits import AuthLimiters
from app.modules.auth.router import clear_refresh_cookie
from app.modules.auth.router import router as auth_router
from app.modules.auth.service import (
    EmailAlreadyRegistered,
    IncorrectCurrentPassword,
    InvalidCredentials,
    RegistrationDisabled,
    SamePasswordError,
)
from app.modules.auth.sessions import InvalidRefreshToken, RefreshTokenReused
from app.modules.ingest.router import router as ingest_router
from app.modules.platform.router import router as platform_router
from app.modules.pricing.router import router as pricing_router
from app.modules.pricing.service import DuplicatePriceError
from app.modules.providers.crypto import ProviderCredentialsKeyError
from app.modules.providers.router import router as providers_router
from app.modules.providers.service import DuplicateProviderError, ProviderNotFoundError
from app.modules.usage.router import router as usage_router
from app.modules.users.router import router as users_router
from app.modules.users.service import LastAdminError, UserNotFound


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    if settings is None:
        settings = get_settings()

    setup_logging(settings)

    is_prod = settings.app_env == "prod"
    app = FastAPI(
        title="Kestrel AI Control Center API",
        version="0.1.0",
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        openapi_url=None if is_prod else "/openapi.json",
    )

    # Domain Exception Handlers
    @app.exception_handler(RegistrationDisabled)
    def registration_disabled_handler(request: Request, exc: RegistrationDisabled) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={"detail": "Registration is currently disabled"},
        )

    @app.exception_handler(EmailAlreadyRegistered)
    def email_already_registered_handler(
        request: Request, exc: EmailAlreadyRegistered
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={"detail": "Email already registered"},
        )

    @app.exception_handler(InvalidCredentials)
    def invalid_credentials_handler(request: Request, exc: InvalidCredentials) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": "Invalid email or password"},
            headers={"WWW-Authenticate": "Bearer"},
        )

    @app.exception_handler(InvalidRefreshToken)
    def invalid_refresh_token_handler(request: Request, exc: InvalidRefreshToken) -> JSONResponse:
        resp = JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": "Invalid or expired refresh token"},
        )
        clear_refresh_cookie(resp, settings)
        return resp

    @app.exception_handler(RefreshTokenReused)
    def refresh_token_reused_handler(request: Request, exc: RefreshTokenReused) -> JSONResponse:
        resp = JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": "Invalid or expired refresh token"},
        )
        clear_refresh_cookie(resp, settings)
        return resp

    @app.exception_handler(UserNotFound)
    def user_not_found_handler(request: Request, exc: UserNotFound) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": "User not found"},
        )

    @app.exception_handler(LastAdminError)
    def last_admin_error_handler(request: Request, exc: LastAdminError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={"detail": "Cannot remove the last active admin"},
        )

    @app.exception_handler(IncorrectCurrentPassword)
    def incorrect_current_password_handler(
        request: Request, exc: IncorrectCurrentPassword
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"detail": "Current password is incorrect"},
        )

    @app.exception_handler(SamePasswordError)
    def same_password_error_handler(request: Request, exc: SamePasswordError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"detail": "New password must be different"},
        )

    @app.exception_handler(ApiKeyNotFound)
    def api_key_not_found_handler(request: Request, exc: ApiKeyNotFound) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": "API key not found"},
        )

    @app.exception_handler(RequestValidationError)
    def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        sanitized = [
            {
                "type": err.get("type"),
                "loc": list(err.get("loc", ())),
                "msg": err.get("msg"),
            }
            for err in exc.errors()
        ]
        return JSONResponse(
            status_code=422,
            content={"detail": sanitized},
        )

    @app.exception_handler(ApiKeyLimitError)
    def api_key_limit_error_handler(request: Request, exc: ApiKeyLimitError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={"detail": "API key limit reached"},
        )

    @app.exception_handler(DuplicatePriceError)
    def duplicate_price_error_handler(request: Request, exc: DuplicatePriceError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={"detail": "A price for this model and date already exists"},
        )

    @app.exception_handler(AnalyticsTimeout)
    def analytics_timeout_handler(request: Request, exc: AnalyticsTimeout) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"detail": "Analytics query timed out"},
        )

    @app.exception_handler(ProviderNotFoundError)
    def provider_not_found_handler(request: Request, exc: ProviderNotFoundError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": "Provider connection not found"},
        )

    @app.exception_handler(DuplicateProviderError)
    def duplicate_provider_handler(request: Request, exc: DuplicateProviderError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={"detail": "A provider connection with this name already exists"},
        )

    @app.exception_handler(ProviderCredentialsKeyError)
    def provider_credentials_key_handler(
        request: Request, exc: ProviderCredentialsKeyError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"detail": "Provider credentials encryption key is not configured"},
        )

    @app.exception_handler(AlertRuleNotFoundError)
    def alert_rule_not_found_handler(request: Request, exc: AlertRuleNotFoundError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": "Alert rule not found"},
        )

    @app.exception_handler(AlertNotFoundError)
    def alert_not_found_handler(request: Request, exc: AlertNotFoundError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": "Alert not found"},
        )

    app.state.auth_limiters = AuthLimiters()
    app.add_middleware(RequestIdAndLoggingMiddleware)

    # Unversioned infrastructure probes (ADR-014)
    app.include_router(platform_router)

    # Versioned domain APIs (ADR-014)
    app.include_router(auth_router, prefix="/api/v1")
    app.include_router(users_router, prefix="/api/v1")
    app.include_router(api_keys_router, prefix="/api/v1")
    app.include_router(ingest_router, prefix="/api/v1")
    app.include_router(usage_router, prefix="/api/v1")
    app.include_router(pricing_router, prefix="/api/v1")
    app.include_router(providers_router, prefix="/api/v1")
    app.include_router(alerts_router, prefix="/api/v1")
    app.include_router(analytics_router, prefix="/api/v1")
    app.include_router(audit_router, prefix="/api/v1")

    return app


app = create_app()
