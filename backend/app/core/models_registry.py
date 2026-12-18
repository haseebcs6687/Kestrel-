"""Central registry importing all application models for Alembic metadata discovery."""

from app.modules.alerts.models import Alert, AlertRule  # noqa: F401
from app.modules.api_keys.models import ApiKey  # noqa: F401
from app.modules.audit.models import AuditLog  # noqa: F401
from app.modules.auth.models import RefreshToken, User  # noqa: F401
from app.modules.pricing.models import ModelPrice  # noqa: F401
from app.modules.providers.models import ProviderConnection, ProviderHealthCheck  # noqa: F401
from app.modules.usage.models import UsageEvent  # noqa: F401
from app.modules.workspaces.models import Workspace  # noqa: F401
