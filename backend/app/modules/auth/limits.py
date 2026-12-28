"""Rate limits applied to sign-in endpoints."""

from dataclasses import dataclass, field

from fastapi import HTTPException, Request, status

from app.core.rate_limit import SlidingWindowLimiter

FAILED_LOGIN_WINDOW_SECONDS = 15 * 60
FAILED_LOGINS_PER_CLIENT_AND_EMAIL = 5
FAILED_LOGINS_PER_EMAIL = 30
DEMO_LOGINS_PER_CLIENT_PER_MINUTE = 30


@dataclass
class AuthLimiters:
    """Limiter set owned by one application instance."""

    client_and_email: SlidingWindowLimiter = field(
        default_factory=lambda: SlidingWindowLimiter(
            limit=FAILED_LOGINS_PER_CLIENT_AND_EMAIL, window_seconds=FAILED_LOGIN_WINDOW_SECONDS
        )
    )
    email: SlidingWindowLimiter = field(
        default_factory=lambda: SlidingWindowLimiter(
            limit=FAILED_LOGINS_PER_EMAIL, window_seconds=FAILED_LOGIN_WINDOW_SECONDS
        )
    )
    demo: SlidingWindowLimiter = field(
        default_factory=lambda: SlidingWindowLimiter(
            limit=DEMO_LOGINS_PER_CLIENT_PER_MINUTE, window_seconds=60
        )
    )


def get_auth_limiters(request: Request) -> AuthLimiters:
    return request.app.state.auth_limiters


def client_address(request: Request) -> str:
    """Peer address as resolved by the server. Forwarded headers are not trusted here."""
    return request.client.host if request.client else "unknown"


def too_many_requests(retry_after: int) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail="Too many attempts. Please try again later.",
        headers={"Retry-After": str(retry_after)},
    )
