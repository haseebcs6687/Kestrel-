"""Request-ID extraction and access-log middleware for HTTP requests."""

import re
import time
import uuid

import structlog
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from app.core.metrics import record_http_request

REQUEST_ID_HEADER = "X-Request-ID"
REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
logger = structlog.get_logger("kestrel.access")


def _collect_route_templates(
    routes: object,
    prefix: str = "",
    out: dict[int, str] | None = None,
) -> dict[int, str]:
    """Recursively map FastAPI route object ids to full prefixed path templates."""
    if out is None:
        out = {}
    if not isinstance(routes, (list, tuple)):
        return out
    for route in routes:
        include_ctx = getattr(route, "include_context", None)
        orig_router = getattr(route, "original_router", None)
        if include_ctx is not None and orig_router is not None:
            inc_prefix = getattr(include_ctx, "prefix", "") or ""
            _collect_route_templates(
                getattr(orig_router, "routes", ()),
                f"{prefix}{inc_prefix}",
                out,
            )
            continue

        nested_routes = getattr(route, "routes", None)
        route_path = getattr(route, "path", None)
        if nested_routes is not None and route_path is not None:
            _collect_route_templates(nested_routes, f"{prefix}{route_path}", out)
            continue

        if isinstance(route_path, str) and route_path:
            out[id(route)] = f"{prefix}{route_path}"
    return out


def _resolve_path_template(request: Request, template_cache: dict[int, str]) -> str:
    """Resolve FastAPI matched route template so metrics labels stay bounded."""
    route = request.scope.get("route")
    if route is None:
        return "unmatched"
    if not template_cache:
        app = request.scope.get("app")
        if app is not None:
            _collect_route_templates(getattr(app, "routes", ()), "", template_cache)
    cached = template_cache.get(id(route))
    if cached:
        return cached
    route_path = getattr(route, "path", None)
    if isinstance(route_path, str) and route_path:
        return route_path
    return "unmatched"


class RequestIdAndLoggingMiddleware(BaseHTTPMiddleware):
    """Middleware that assigns/validates X-Request-ID, logs access, and records metrics."""

    def __init__(self, app) -> None:
        super().__init__(app)
        self._route_templates: dict[int, str] = {}

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        structlog.contextvars.clear_contextvars()
        incoming_id = request.headers.get(REQUEST_ID_HEADER)
        if incoming_id and REQUEST_ID_PATTERN.match(incoming_id):
            request_id = incoming_id
        else:
            request_id = uuid.uuid4().hex

        structlog.contextvars.bind_contextvars(request_id=request_id)
        start_time = time.perf_counter()

        try:
            response = await call_next(request)
            elapsed_seconds = time.perf_counter() - start_time
            duration_ms = round(elapsed_seconds * 1000, 2)
            path_template = _resolve_path_template(request, self._route_templates)
            record_http_request(
                method=request.method,
                path_template=path_template,
                status_code=response.status_code,
                duration_seconds=elapsed_seconds,
            )
            response.headers[REQUEST_ID_HEADER] = request_id
            logger.info(
                "request_completed",
                method=request.method,
                path=request.url.path,
                status_code=response.status_code,
                duration_ms=duration_ms,
            )
            return response
        except Exception:
            elapsed_seconds = time.perf_counter() - start_time
            duration_ms = round(elapsed_seconds * 1000, 2)
            record_http_request(
                method=request.method,
                path_template=_resolve_path_template(request, self._route_templates),
                status_code=500,
                duration_seconds=elapsed_seconds,
            )
            logger.exception(
                "request_failed",
                method=request.method,
                path=request.url.path,
                duration_ms=duration_ms,
            )
            raise
        finally:
            structlog.contextvars.clear_contextvars()
