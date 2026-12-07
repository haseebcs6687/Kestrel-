"""Analytics performance measurement CLI targeting scratch *_perf databases only."""

from __future__ import annotations

import argparse
import ctypes
import json
import math
import os
import platform
import shutil
import statistics
import subprocess
import sys
import time
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_session_factory
from app.modules.usage.models import UsageEvent


def _nearest_rank_p95(values: list[float]) -> float:
    """Compute 95th percentile using the nearest-rank definition."""
    ordered = sorted(values)
    rank = max(1, math.ceil(0.95 * len(ordered)))
    return ordered[rank - 1]


def _get_total_ram_bytes() -> int | None:
    """Read host physical RAM size in bytes using OS-native stdlib primitives."""
    if sys.platform == "win32":

        class _MemoryStatusEx(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        stat = _MemoryStatusEx()
        stat.dwLength = ctypes.sizeof(_MemoryStatusEx)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
            return int(stat.ullTotalPhys)
    meminfo = Path("/proc/meminfo")
    if meminfo.exists():
        for line in meminfo.read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.startswith("MemTotal:"):
                kb = int(line.split()[1])
                return kb * 1024
    return None


def _get_cpu_model() -> str:
    """Return human-readable CPU model string."""
    if sys.platform == "win32":
        try:
            import winreg

            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
            ) as key:
                val, _ = winreg.QueryValueEx(key, "ProcessorNameString")
                if isinstance(val, str) and val.strip():
                    return val.strip()
        except OSError:
            pass
    return platform.processor() or platform.machine()


def _read_wslconfig_settings() -> dict[str, str]:
    """Extract memory and processors lines from %USERPROFILE%/.wslconfig if present."""
    wslconfig = Path.home() / ".wslconfig"
    if not wslconfig.exists():
        return {"status": "not present"}
    result: dict[str, str] = {"status": "present"}
    for raw_line in wslconfig.read_text(encoding="utf-8", errors="ignore").splitlines():
        stripped = raw_line.strip()
        lowered = stripped.lower()
        if lowered.startswith(("memory", "processors")):
            key, _, val = stripped.partition("=")
            result[key.strip().lower()] = val.strip()
    return result


def _get_postgres_docker_image() -> str:
    """Inspect postgres container image tag via docker CLI without leaking secrets."""
    docker_bin = shutil.which("docker")
    if not docker_bin:
        return "unknown"
    try:
        res = subprocess.run(  # noqa: S603
            [docker_bin, "inspect", "kestrel-postgres-1", "--format", "{{.Config.Image}}"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if res.returncode == 0 and res.stdout.strip():
            return res.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return "unknown"


def _collect_db_and_env_facts(session: Session, workspace_id: uuid.UUID) -> dict[str, Any]:
    """Read table/index sizes, Postgres version, demo event count, and host specs."""
    row_count = int(
        session.scalar(
            select(func.count(UsageEvent.id)).where(UsageEvent.workspace_id == workspace_id)
        )
        or 0
    )
    sizes = (
        session.execute(
            text(
                """
                SELECT
                    version() AS pg_version,
                    pg_total_relation_size('usage_events') AS total_bytes,
                    pg_size_pretty(pg_total_relation_size('usage_events')) AS total_pretty,
                    pg_indexes_size('usage_events') AS indexes_bytes,
                    pg_size_pretty(pg_indexes_size('usage_events')) AS indexes_pretty
                """
            )
        )
        .mappings()
        .one()
    )
    ram_bytes = _get_total_ram_bytes()
    return {
        "database_name": str(session.execute(text("SELECT current_database()")).scalar_one()),
        "demo_workspace_usage_events": row_count,
        "usage_events_total_bytes": int(sizes["total_bytes"]),
        "usage_events_total_pretty": str(sizes["total_pretty"]),
        "usage_events_indexes_bytes": int(sizes["indexes_bytes"]),
        "usage_events_indexes_pretty": str(sizes["indexes_pretty"]),
        "postgres_version": str(sizes["pg_version"]),
        "postgres_docker_image": _get_postgres_docker_image(),
        "os": platform.platform(),
        "cpu_model": _get_cpu_model(),
        "logical_cpu_count": os.cpu_count(),
        "total_ram_bytes": ram_bytes,
        "total_ram_gib": round(ram_bytes / (1024**3), 2) if ram_bytes is not None else None,
        "wslconfig": _read_wslconfig_settings(),
    }


SUPPORTED_ENDPOINTS: tuple[str, ...] = (
    "summary",
    "timeseries",
    "breakdown_model",
    "breakdown_provider",
    "latency_distribution",
    "cost_anomalies",
    "usage_feed",
)


def _filter_targets(
    targets: list[tuple[str, str, dict[str, Any]]],
    selected_endpoints: list[str] | None,
) -> list[tuple[str, str, dict[str, Any]]]:
    """Filter endpoint targets when --endpoint flags were explicitly supplied."""
    if not selected_endpoints:
        return targets
    wanted = set(selected_endpoints)
    return [item for item in targets if item[0] in wanted]


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.cli.measure_analytics",
        description="Measure analytics HTTP latency against a scratch *_perf database.",
    )
    parser.add_argument("--base-url", default="http://127.0.0.1:8000", help="API base URL.")
    parser.add_argument("--email", default="demo@example.com", help="Demo user email.")
    parser.add_argument("--repeats", type=int, default=20, help="Measured requests per cell.")
    parser.add_argument("--warmups", type=int, default=3, help="Warmup requests per cell.")
    parser.add_argument(
        "--endpoint",
        dest="endpoints",
        action="append",
        choices=SUPPORTED_ENDPOINTS,
        default=None,
        help="Optional endpoint name filter (repeatable).",
    )
    parser.add_argument("--output", type=str, default=None, help="Output JSON report path.")
    return parser


def main(argv: list[str] | None = None) -> int:
    """Execute analytics benchmarks after verifying dev-only and *_perf DB guards."""
    parser = _build_parser()
    args = parser.parse_args(argv)
    if args.repeats < 1 or args.warmups < 0:
        print("Error: --repeats must be >= 1 and --warmups >= 0.", file=sys.stderr)
        return 2

    settings = get_settings()
    if settings.app_env != "dev":
        print("refusing: not a perf database", file=sys.stderr)
        return 1

    session_factory = get_session_factory()
    with session_factory() as session:
        current_db = str(session.execute(text("SELECT current_database()")).scalar_one() or "")
        if not current_db.endswith("_perf"):
            print("refusing: not a perf database", file=sys.stderr)
            return 1

    password = os.environ.get("KESTREL_DEMO_PASSWORD")
    if not password:
        print("Error: KESTREL_DEMO_PASSWORD environment variable is required.", file=sys.stderr)
        return 1

    base_url = args.base_url.rstrip("/")
    now_utc = datetime.now(UTC)
    ranges: list[tuple[str, timedelta, str]] = [
        ("24h", timedelta(hours=24), "hour"),
        ("7d", timedelta(days=7), "hour"),
        ("30d", timedelta(days=30), "day"),
    ]

    results: list[dict[str, Any]] = []
    with httpx.Client(base_url=base_url, timeout=30.0) as client:
        login_resp = client.post(
            "/api/v1/auth/login",
            json={"email": args.email.strip().lower(), "password": password},
        )
        if login_resp.status_code != 200:
            print(f"Error: login failed with HTTP {login_resp.status_code}.", file=sys.stderr)
            return 1
        token = login_resp.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        me_resp = client.get("/api/v1/auth/me", headers=headers)
        if me_resp.status_code != 200:
            print(f"Error: /auth/me failed with HTTP {me_resp.status_code}.", file=sys.stderr)
            return 1
        workspace_id = uuid.UUID(me_resp.json()["workspace"]["id"])

        for range_label, delta, ts_interval in ranges:
            to_ts = now_utc
            from_ts = to_ts - delta
            win_params = {"from": from_ts.isoformat(), "to": to_ts.isoformat()}

            targets: list[tuple[str, str, dict[str, Any]]] = [
                ("summary", "/api/v1/analytics/summary", win_params),
                (
                    "timeseries",
                    "/api/v1/analytics/timeseries",
                    {**win_params, "interval": ts_interval},
                ),
                (
                    "breakdown_model",
                    "/api/v1/analytics/breakdown",
                    {**win_params, "by": "model"},
                ),
                (
                    "breakdown_provider",
                    "/api/v1/analytics/breakdown",
                    {**win_params, "by": "provider"},
                ),
                (
                    "latency_distribution",
                    "/api/v1/analytics/latency-distribution",
                    win_params,
                ),
                ("cost_anomalies", "/api/v1/analytics/cost-anomalies", win_params),
                ("usage_feed", "/api/v1/usage/events", {"limit": 50}),
            ]

            for ep_name, path, q_params in _filter_targets(targets, args.endpoints):
                for _ in range(args.warmups):
                    w_resp = client.get(path, params=q_params, headers=headers)
                    if w_resp.status_code != 200:
                        print(
                            f"Abort: warmup {ep_name} ({range_label}) HTTP {w_resp.status_code}",
                            file=sys.stderr,
                        )
                        return 1

                timings_ms: list[float] = []
                resp_bytes = 0
                status_code = 200
                for _ in range(args.repeats):
                    t0 = time.perf_counter()
                    r = client.get(path, params=q_params, headers=headers)
                    t1 = time.perf_counter()
                    if r.status_code != 200:
                        print(
                            f"Abort: {ep_name} ({range_label}) returned HTTP {r.status_code}",
                            file=sys.stderr,
                        )
                        return 1
                    timings_ms.append((t1 - t0) * 1000.0)
                    resp_bytes = len(r.content)
                    status_code = r.status_code

                results.append(
                    {
                        "endpoint": ep_name,
                        "range": range_label,
                        "repeats": args.repeats,
                        "min_ms": round(min(timings_ms), 2),
                        "median_ms": round(statistics.median(timings_ms), 2),
                        "p95_ms": round(_nearest_rank_p95(timings_ms), 2),
                        "max_ms": round(max(timings_ms), 2),
                        "response_bytes": resp_bytes,
                        "status": status_code,
                    }
                )

    with session_factory() as session:
        facts = _collect_db_and_env_facts(session, workspace_id)

    payload = {
        "measured_at": now_utc.isoformat(),
        "warmups": args.warmups,
        "repeats": args.repeats,
        "environment": facts,
        "measurements": results,
    }

    print(
        f"Database: {facts['database_name']} | Events: {facts['demo_workspace_usage_events']} | "
        f"Table: {facts['usage_events_total_pretty']} ({facts['usage_events_total_bytes']} B) | "
        f"Indexes: {facts['usage_events_indexes_pretty']} ({facts['usage_events_indexes_bytes']} B)"
    )
    print(
        f"Host: {facts['os']} | CPU: {facts['cpu_model']} ({facts['logical_cpu_count']} cores) | "
        f"RAM: {facts['total_ram_gib']} GiB | WSL: {facts['wslconfig']} | "
        f"Image: {facts['postgres_docker_image']}"
    )
    print(
        f"{'Endpoint':<22} {'Range':<6} {'Rep':>3} {'Min ms':>8} {'Med ms':>8} "
        f"{'P95 ms':>8} {'Max ms':>8} {'Bytes':>8} {'HTTP':>4}"
    )
    print("-" * 86)
    for row in results:
        print(
            f"{row['endpoint']:<22} {row['range']:<6} {row['repeats']:>3} "
            f"{row['min_ms']:>8.2f} {row['median_ms']:>8.2f} {row['p95_ms']:>8.2f} "
            f"{row['max_ms']:>8.2f} {row['response_bytes']:>8} {row['status']:>4}"
        )

    if args.output:
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
