"""Tests for Alembic migration lifecycle and schema drift detection."""

import uuid
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Engine

from app.core.config import get_settings

REPO_ROOT = Path(__file__).resolve().parents[2]
THROWAWAY_DB = "kestrel_migration_test"


@pytest.fixture(scope="module")
def throwaway_db() -> Generator[Engine]:
    """Create a temporary database for testing migrations and guarantee cleanup."""
    if not THROWAWAY_DB.endswith("_test"):
        raise RuntimeError(
            f"Safety guard violation: throwaway test database '{THROWAWAY_DB}' "
            "must end with '_test'"
        )

    base_settings = get_settings()
    maint_url = base_settings.get_database_url().set(database="postgres")
    maint_engine = create_engine(maint_url, isolation_level="AUTOCOMMIT")

    # Drop existing if left behind, then create fresh
    with maint_engine.connect() as conn:
        conn.execute(
            text(
                """
                SELECT pg_terminate_backend(pid)
                FROM pg_stat_activity
                WHERE datname = :dbname AND pid <> pg_backend_pid();
                """
            ),
            {"dbname": THROWAWAY_DB},
        )
        conn.execute(text(f'DROP DATABASE IF EXISTS "{THROWAWAY_DB}"'))
        conn.execute(text(f'CREATE DATABASE "{THROWAWAY_DB}"'))

    throwaway_url = base_settings.get_database_url().set(database=THROWAWAY_DB)
    engine = create_engine(throwaway_url, pool_pre_ping=True)

    try:
        yield engine
    finally:
        engine.dispose()
        with maint_engine.connect() as conn:
            conn.execute(
                text(
                    """
                    SELECT pg_terminate_backend(pid)
                    FROM pg_stat_activity
                    WHERE datname = :dbname AND pid <> pg_backend_pid();
                    """
                ),
                {"dbname": THROWAWAY_DB},
            )
            conn.execute(text(f'DROP DATABASE IF EXISTS "{THROWAWAY_DB}"'))
        maint_engine.dispose()


def test_migration_lifecycle_upgrade_downgrade_upgrade(throwaway_db: Engine) -> None:
    """Verify upgrade head -> downgrade base -> upgrade head lifecycle."""
    alembic_ini_path = REPO_ROOT / "backend" / "alembic.ini"
    alembic_cfg = Config(str(alembic_ini_path))
    alembic_cfg.set_main_option("script_location", str(REPO_ROOT / "backend" / "migrations"))
    alembic_cfg.attributes["sqlalchemy_url"] = throwaway_db.url

    # 1. Upgrade to head
    command.upgrade(alembic_cfg, "head")

    inspector = inspect(throwaway_db)
    tables = inspector.get_table_names()
    assert "workspaces" in tables
    assert "users" in tables
    assert "refresh_tokens" in tables
    assert "audit_logs" in tables
    assert "alembic_version" in tables

    # Verify index on users, refresh_tokens, and audit_logs
    indexes_users = [idx["name"] for idx in inspector.get_indexes("users")]
    assert "ix_users_workspace_id" in indexes_users

    indexes_refresh = [idx["name"] for idx in inspector.get_indexes("refresh_tokens")]
    assert "ix_refresh_tokens_family_id" in indexes_refresh
    assert "ix_refresh_tokens_token_hash" in indexes_refresh

    indexes_audit = [idx["name"] for idx in inspector.get_indexes("audit_logs")]
    assert "ix_audit_logs_workspace_id_created_at" in indexes_audit

    # 2. Downgrade to base
    command.downgrade(alembic_cfg, "base")

    inspector = inspect(throwaway_db)
    remaining_tables = inspector.get_table_names()
    assert "workspaces" not in remaining_tables
    assert "users" not in remaining_tables
    assert "refresh_tokens" not in remaining_tables
    assert "audit_logs" not in remaining_tables
    assert remaining_tables == ["alembic_version"]

    # 3. Upgrade to head again
    command.upgrade(alembic_cfg, "head")

    inspector = inspect(throwaway_db)
    recreated_tables = inspector.get_table_names()
    assert "workspaces" in recreated_tables
    assert "users" in recreated_tables
    assert "refresh_tokens" in recreated_tables
    assert "audit_logs" in recreated_tables


def test_migration_0002_step_downgrade_and_reupgrade(throwaway_db: Engine) -> None:
    """Verify migration 0002 applies, downgrades to 0001, and re-applies cleanly."""
    alembic_ini_path = REPO_ROOT / "backend" / "alembic.ini"
    alembic_cfg = Config(str(alembic_ini_path))
    alembic_cfg.set_main_option("script_location", str(REPO_ROOT / "backend" / "migrations"))
    alembic_cfg.attributes["sqlalchemy_url"] = throwaway_db.url

    # 1. Start from 0002 (head)
    command.upgrade(alembic_cfg, "0002")
    inspector = inspect(throwaway_db)
    tables = inspector.get_table_names()
    assert "refresh_tokens" in tables
    assert "audit_logs" in tables
    assert "workspaces" in tables
    assert "users" in tables

    # 2. Downgrade one step to 0001
    command.downgrade(alembic_cfg, "0001")
    inspector = inspect(throwaway_db)
    tables_step = inspector.get_table_names()
    assert "refresh_tokens" not in tables_step
    assert "audit_logs" not in tables_step
    assert "workspaces" in tables_step
    assert "users" in tables_step

    # 3. Re-upgrade to 0002
    command.upgrade(alembic_cfg, "0002")
    inspector = inspect(throwaway_db)
    tables_reup = inspector.get_table_names()
    assert "refresh_tokens" in tables_reup
    assert "audit_logs" in tables_reup


def test_alembic_check_no_schema_drift(throwaway_db: Engine) -> None:
    """Verify alembic check detects no drift between SQLAlchemy models and migrations."""
    alembic_ini_path = REPO_ROOT / "backend" / "alembic.ini"
    alembic_cfg = Config(str(alembic_ini_path))
    alembic_cfg.set_main_option("script_location", str(REPO_ROOT / "backend" / "migrations"))
    alembic_cfg.attributes["sqlalchemy_url"] = throwaway_db.url

    # Ensures throwaway DB is at head
    command.upgrade(alembic_cfg, "head")

    # command.check raises CommandError if drift is detected
    command.check(alembic_cfg)


def test_migration_0003_upgrade_downgrade_and_abort_with_rows(throwaway_db: Engine) -> None:
    """Verify migration 0003 aborts when audit_logs has rows, and downgrades/reupgrades cleanly."""
    alembic_ini_path = REPO_ROOT / "backend" / "alembic.ini"
    alembic_cfg = Config(str(alembic_ini_path))
    alembic_cfg.set_main_option("script_location", str(REPO_ROOT / "backend" / "migrations"))
    alembic_cfg.attributes["sqlalchemy_url"] = throwaway_db.url

    # 1. Start from 0002
    command.downgrade(alembic_cfg, "base")
    command.upgrade(alembic_cfg, "0002")

    # 2. Insert dummy workspace and dummy audit_log row into 0002 schema
    with throwaway_db.connect() as conn:
        ws_id = uuid.uuid4()
        conn.execute(
            text(
                """
                INSERT INTO workspaces (id, name, slug)
                VALUES (:id, 'Test WS', 'test-ws-abort');
                """
            ),
            {"id": ws_id},
        )
        conn.execute(
            text(
                """
                INSERT INTO audit_logs (id, workspace_id, actor_type, action, resource_type)
                VALUES (gen_random_uuid(), :ws, 'system', 'test.abort', 'test');
                """
            ),
            {"ws": ws_id},
        )
        conn.commit()

    # 3. Attempt upgrade to 0003 -> MUST raise RuntimeError (data loss protection)
    with pytest.raises(RuntimeError, match="Cannot rebuild audit_logs: table contains 1 row"):
        command.upgrade(alembic_cfg, "0003")

    # 4. Clean out audit_logs and workspaces
    with throwaway_db.connect() as conn:
        conn.execute(text("DELETE FROM audit_logs;"))
        conn.execute(text("DELETE FROM workspaces;"))
        conn.commit()

    # 5. Now upgrade to 0003 -> MUST succeed
    command.upgrade(alembic_cfg, "0003")

    # 6. Verify 0003 target schema columns
    inspector = inspect(throwaway_db)
    columns = {col["name"] for col in inspector.get_columns("audit_logs")}
    expected = {
        "id",
        "workspace_id",
        "actor_type",
        "actor_user_id",
        "action",
        "target_type",
        "target_id",
        "request_id",
        "details",
        "created_at",
    }
    assert columns == expected
    assert "ip_address" not in columns
    assert "user_agent" not in columns

    # 7. Downgrade to 0002
    command.downgrade(alembic_cfg, "0002")
    inspector_0002 = inspect(throwaway_db)
    cols_0002 = {col["name"] for col in inspector_0002.get_columns("audit_logs")}
    assert "actor_id" in cols_0002
    assert "ip_address" in cols_0002

    # 8. Downgrade to base, then re-upgrade to head
    command.downgrade(alembic_cfg, "base")
    command.upgrade(alembic_cfg, "head")


def test_migration_0004_upgrade_downgrade_and_indexes(throwaway_db: Engine) -> None:
    """Verify migration 0004 creates api_keys and usage_events with partial index."""
    alembic_ini_path = REPO_ROOT / "backend" / "alembic.ini"
    alembic_cfg = Config(str(alembic_ini_path))
    alembic_cfg.set_main_option("script_location", str(REPO_ROOT / "backend" / "migrations"))
    alembic_cfg.attributes["sqlalchemy_url"] = throwaway_db.url

    # 1. Upgrade to head (0004)
    command.upgrade(alembic_cfg, "head")
    inspector = inspect(throwaway_db)
    tables = inspector.get_table_names()
    assert "api_keys" in tables
    assert "usage_events" in tables

    ak_indexes = [idx["name"] for idx in inspector.get_indexes("api_keys")]
    assert "ix_api_keys_workspace_id" in ak_indexes

    usage_indexes = {idx["name"]: idx for idx in inspector.get_indexes("usage_events")}
    assert "ix_usage_events_workspace_id_occurred_at" in usage_indexes
    assert "ix_usage_events_workspace_id_provider_occurred_at" in usage_indexes
    assert "ix_usage_events_workspace_id_model_occurred_at" in usage_indexes
    assert "ix_usage_events_workspace_id_app_name_occurred_at" in usage_indexes
    assert "uq_usage_events_workspace_id_idempotency_key" in usage_indexes

    partial_idx = usage_indexes["uq_usage_events_workspace_id_idempotency_key"]
    assert partial_idx["unique"] is True
    assert "idempotency_key IS NOT NULL" in str(
        partial_idx.get("dialect_options", {}).get("postgresql_where", "")
    )

    # 2. Downgrade one step to 0003
    command.downgrade(alembic_cfg, "0003")
    inspector_0003 = inspect(throwaway_db)
    tables_0003 = inspector_0003.get_table_names()
    assert "api_keys" not in tables_0003
    assert "usage_events" not in tables_0003
    assert "audit_logs" in tables_0003

    # 3. Downgrade to base and re-upgrade to head cleanly
    command.downgrade(alembic_cfg, "base")
    command.upgrade(alembic_cfg, "head")
    command.check(alembic_cfg)


def test_migration_0005_upgrade_downgrade_and_constraints(throwaway_db: Engine) -> None:
    """Verify migration 0005 creates model_prices with constraints and downgrades cleanly."""
    alembic_ini_path = REPO_ROOT / "backend" / "alembic.ini"
    alembic_cfg = Config(str(alembic_ini_path))
    alembic_cfg.set_main_option("script_location", str(REPO_ROOT / "backend" / "migrations"))
    alembic_cfg.attributes["sqlalchemy_url"] = throwaway_db.url

    # 1. Ensure head (0005)
    command.upgrade(alembic_cfg, "head")
    inspector = inspect(throwaway_db)
    assert "model_prices" in inspector.get_table_names()

    cols = {col["name"] for col in inspector.get_columns("model_prices")}
    assert cols == {
        "id",
        "workspace_id",
        "provider",
        "model",
        "input_per_1m_usd",
        "output_per_1m_usd",
        "source_url",
        "effective_from",
        "created_by_user_id",
        "created_at",
    }

    uniques = [u["name"] for u in inspector.get_unique_constraints("model_prices")]
    assert "uq_model_prices_workspace_provider_model_effective_from" in uniques

    checks = {c["name"] for c in inspector.get_check_constraints("model_prices")}
    assert "ck_model_prices_input_per_1m_usd_non_negative" in checks
    assert "ck_model_prices_output_per_1m_usd_non_negative" in checks
    assert "ck_model_prices_source_url_max_length" in checks

    # 2. Downgrade one step to 0004
    command.downgrade(alembic_cfg, "0004")
    inspector_0004 = inspect(throwaway_db)
    tables_0004 = inspector_0004.get_table_names()
    assert "model_prices" not in tables_0004
    assert "usage_events" in tables_0004

    # 3. Re-upgrade to head and verify zero drift
    command.upgrade(alembic_cfg, "head")
    command.check(alembic_cfg)


def test_migration_0006_upgrade_downgrade_and_constraints(throwaway_db: Engine) -> None:
    """Verify migration 0006 creates provider_connections and provider_health_checks cleanly."""
    alembic_ini_path = REPO_ROOT / "backend" / "alembic.ini"
    alembic_cfg = Config(str(alembic_ini_path))
    alembic_cfg.set_main_option("script_location", str(REPO_ROOT / "backend" / "migrations"))
    alembic_cfg.attributes["sqlalchemy_url"] = throwaway_db.url

    command.upgrade(alembic_cfg, "head")
    inspector = inspect(throwaway_db)
    tables = inspector.get_table_names()
    assert "provider_connections" in tables
    assert "provider_health_checks" in tables

    conn_cols = {col["name"] for col in inspector.get_columns("provider_connections")}
    assert conn_cols == {
        "id",
        "workspace_id",
        "name",
        "provider_type",
        "base_url",
        "default_model",
        "encrypted_api_key",
        "is_enabled",
        "created_by_user_id",
        "created_at",
        "updated_at",
    }

    health_cols = {col["name"] for col in inspector.get_columns("provider_health_checks")}
    assert health_cols == {
        "id",
        "workspace_id",
        "provider_connection_id",
        "status",
        "latency_ms",
        "error_type",
        "checked_at",
    }

    conn_uniques = [u["name"] for u in inspector.get_unique_constraints("provider_connections")]
    assert "uq_provider_connections_workspace_name" in conn_uniques

    conn_checks = {c["name"] for c in inspector.get_check_constraints("provider_connections")}
    assert "ck_provider_connections_provider_type_valid" in conn_checks
    assert "ck_provider_connections_base_url_max_length" in conn_checks

    health_checks = {c["name"] for c in inspector.get_check_constraints("provider_health_checks")}
    assert "ck_provider_health_checks_status_valid" in health_checks
    assert "ck_provider_health_checks_latency_ms_non_negative" in health_checks

    conn_indexes = {idx["name"] for idx in inspector.get_indexes("provider_connections")}
    assert "ix_provider_connections_workspace_enabled" in conn_indexes

    health_indexes = {idx["name"] for idx in inspector.get_indexes("provider_health_checks")}
    assert "ix_provider_health_checks_connection_checked_at" in health_indexes
    assert "ix_provider_health_checks_workspace_checked_at" in health_indexes

    command.downgrade(alembic_cfg, "0005")
    inspector_0005 = inspect(throwaway_db)
    tables_0005 = inspector_0005.get_table_names()
    assert "provider_connections" not in tables_0005
    assert "provider_health_checks" not in tables_0005
    assert "model_prices" in tables_0005

    command.upgrade(alembic_cfg, "head")
    command.check(alembic_cfg)


def test_migration_0007_upgrade_downgrade_and_constraints(throwaway_db: Engine) -> None:
    """Verify migration 0007 creates alert_rules and alerts cleanly."""
    alembic_ini_path = REPO_ROOT / "backend" / "alembic.ini"
    alembic_cfg = Config(str(alembic_ini_path))
    alembic_cfg.set_main_option("script_location", str(REPO_ROOT / "backend" / "migrations"))
    alembic_cfg.attributes["sqlalchemy_url"] = throwaway_db.url

    command.upgrade(alembic_cfg, "head")
    inspector = inspect(throwaway_db)
    tables = inspector.get_table_names()
    assert "alert_rules" in tables
    assert "alerts" in tables

    rule_cols = {col["name"] for col in inspector.get_columns("alert_rules")}
    assert rule_cols == {
        "id",
        "workspace_id",
        "name",
        "metric",
        "comparator",
        "threshold",
        "window_minutes",
        "scope_provider",
        "scope_model",
        "severity",
        "is_enabled",
        "created_by_user_id",
        "created_at",
        "updated_at",
    }

    alert_cols = {col["name"] for col in inspector.get_columns("alerts")}
    assert alert_cols == {
        "id",
        "workspace_id",
        "rule_id",
        "dedupe_key",
        "status",
        "severity",
        "summary",
        "observed_value",
        "fired_at",
        "resolved_at",
        "acknowledged_at",
        "acknowledged_by_user_id",
    }

    rule_checks = {c["name"] for c in inspector.get_check_constraints("alert_rules")}
    assert "ck_alert_rules_metric_valid" in rule_checks
    assert "ck_alert_rules_comparator_valid" in rule_checks
    assert "ck_alert_rules_threshold_non_negative" in rule_checks
    assert "ck_alert_rules_window_minutes_positive" in rule_checks
    assert "ck_alert_rules_severity_valid" in rule_checks

    alert_checks = {c["name"] for c in inspector.get_check_constraints("alerts")}
    assert "ck_alerts_status_valid" in alert_checks
    assert "ck_alerts_severity_valid" in alert_checks

    rule_indexes = {idx["name"] for idx in inspector.get_indexes("alert_rules")}
    assert "ix_alert_rules_workspace_enabled" in rule_indexes

    alert_indexes = {idx["name"] for idx in inspector.get_indexes("alerts")}
    assert "uq_alerts_workspace_dedupe_firing" in alert_indexes
    assert "ix_alerts_workspace_fired_at" in alert_indexes
    assert "ix_alerts_rule_id_status" in alert_indexes

    command.downgrade(alembic_cfg, "0006")
    inspector_0006 = inspect(throwaway_db)
    tables_0006 = inspector_0006.get_table_names()
    assert "alert_rules" not in tables_0006
    assert "alerts" not in tables_0006
    assert "provider_connections" in tables_0006

    command.upgrade(alembic_cfg, "head")
    command.check(alembic_cfg)
