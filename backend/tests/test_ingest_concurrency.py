"""Concurrency race tests for idempotent telemetry ingestion."""

import threading
import uuid
from collections.abc import Generator
from datetime import UTC, datetime
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.main import create_app
from app.modules.api_keys.models import ApiKey
from app.modules.api_keys.security import generate_api_key
from app.modules.auth.models import Role, User
from app.modules.auth.security import hash_password
from app.modules.ingest.schemas import IngestEventRequest
from app.modules.ingest.service import build_ingest_insert_statement
from app.modules.usage.models import UsageEvent
from app.modules.workspaces.models import Workspace


def test_ingest_statement_compiles_with_on_conflict_do_nothing() -> None:
    """Verify PostgreSQL ingest insert statement compiles with ON CONFLICT DO NOTHING."""
    payload = IngestEventRequest(
        occurred_at=datetime.now(UTC),
        app_name="test-app",
        provider="openai",
        model="gpt-4o",
        input_tokens=10,
        output_tokens=20,
        token_source="measured",
        latency_ms=50,
        status="success",
        idempotency_key="race-compile-key",
    )
    stmt = build_ingest_insert_statement(workspace_id=uuid.uuid4(), payload=payload)
    compiled = str(stmt.compile(dialect=postgresql.dialect()))
    assert "ON CONFLICT" in compiled
    assert "DO NOTHING" in compiled
    assert "RETURNING" in compiled


def test_ingest_idempotency_concurrency_race(test_engine: Engine) -> None:
    """Two concurrent POST requests with identical idempotency_key yield one 201, one 200."""
    ws_id = uuid.uuid4()
    user_id = uuid.uuid4()
    full_key, prefix, key_hash = generate_api_key()

    with Session(test_engine) as setup_session:
        ws = Workspace(
            id=ws_id,
            name="Ingest Race WS",
            slug=f"ingest-race-{ws_id.hex[:6]}",
        )
        user = User(
            id=user_id,
            workspace_id=ws_id,
            email=f"race_{ws_id.hex[:4]}@example.com",
            password_hash=hash_password("RacePass12345!"),
            role=Role.ADMIN.value,
            is_active=True,
        )
        key = ApiKey(
            workspace_id=ws_id,
            name="Race Key",
            key_prefix=prefix,
            key_hash=key_hash,
            created_by_user_id=user_id,
        )
        setup_session.add_all([ws, user, key])
        setup_session.commit()

    app = create_app()

    def override_get_db() -> Generator[Session]:
        with Session(test_engine) as thread_session:
            yield thread_session

    app.dependency_overrides[get_db] = override_get_db

    barrier = threading.Barrier(2, timeout=10)
    statuses: list[int] = []
    bodies: list[dict[str, Any]] = []
    lock = threading.Lock()
    shared_payload = {
        "occurred_at": datetime.now(UTC).isoformat(),
        "app_name": "race-app",
        "provider": "openai",
        "model": "gpt-4o",
        "input_tokens": 50,
        "output_tokens": 25,
        "token_source": "measured",
        "latency_ms": 120,
        "status": "success",
        "idempotency_key": f"race-key-{ws_id.hex[:8]}",
    }

    def worker() -> None:
        with TestClient(app) as client:
            barrier.wait()
            resp = client.post(
                "/api/v1/ingest/events",
                json=shared_payload,
                headers={"X-API-Key": full_key},
            )
            with lock:
                statuses.append(resp.status_code)
                bodies.append(resp.json())

    t1 = threading.Thread(target=worker, name="IngestRace-1")
    t2 = threading.Thread(target=worker, name="IngestRace-2")

    try:
        t1.start()
        t2.start()

        t1.join(timeout=20)
        t2.join(timeout=20)

        assert not t1.is_alive(), "Ingest thread 1 timed out"
        assert not t2.is_alive(), "Ingest thread 2 timed out"

        assert sorted(statuses) == [200, 201], f"Unexpected statuses: {statuses}, {bodies}"
        created_bodies = [b for b in bodies if b.get("status") == "created"]
        dup_bodies = [b for b in bodies if b.get("status") == "duplicate"]
        assert len(created_bodies) == 1
        assert len(dup_bodies) == 1

        with Session(test_engine) as verify_session:
            count = verify_session.scalar(
                select(func.count()).select_from(UsageEvent).where(UsageEvent.workspace_id == ws_id)
            )
            assert count == 1

    finally:
        app.dependency_overrides.clear()
        with Session(test_engine) as cleanup_session:
            cleanup_session.execute(delete(UsageEvent).where(UsageEvent.workspace_id == ws_id))
            cleanup_session.execute(delete(ApiKey).where(ApiKey.workspace_id == ws_id))
            cleanup_session.execute(delete(User).where(User.workspace_id == ws_id))
            cleanup_session.execute(delete(Workspace).where(Workspace.id == ws_id))
            cleanup_session.commit()

            assert cleanup_session.scalar(select(func.count()).select_from(UsageEvent)) == 0
            assert cleanup_session.scalar(select(func.count()).select_from(ApiKey)) == 0
            assert cleanup_session.scalar(select(func.count()).select_from(User)) == 0
            assert cleanup_session.scalar(select(func.count()).select_from(Workspace)) == 0
