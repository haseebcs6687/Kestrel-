"""The hosting configuration has to keep pointing at things that exist."""

import importlib
import json
import tomllib
from pathlib import Path

from fastapi import FastAPI

BACKEND = Path(__file__).resolve().parents[1]


def test_vercel_entrypoint_resolves_and_uses_a_single_region() -> None:
    pyproject = tomllib.loads((BACKEND / "pyproject.toml").read_text(encoding="utf-8"))
    module_name, _, attribute = pyproject["tool"]["vercel"]["entrypoint"].partition(":")

    assert isinstance(getattr(importlib.import_module(module_name), attribute), FastAPI)
    # The free plan rejects a deployment that asks for more than one region.
    config = json.loads((BACKEND / "vercel.json").read_text(encoding="utf-8"))
    assert len(config["regions"]) == 1
