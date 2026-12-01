"""WS3 benchmark: Firestore reads, handler time and payload of every admin GET endpoint on the full synthetic corpus.

Opt-in, local emulator only: `scripts/staging/test_emulator.py --benchmark`. Reads are comparable with production
records (`firestore_reads`); emulator durations only rank endpoints against each other and are not production latency.
"""
import ast
import importlib
import json
import os
import re
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.request import ProxyHandler, build_opener

from flask import Flask, request

from config.firebase_config import db
from tests.synthetic_api.conftest import _loader as loader
from tests.synthetic_api.test_seed_resume import generator

ROOT = Path(__file__).resolve().parents[3]
FUNCTIONS = ROOT / "mcp-backend/functions"
REPORT = ROOT / ".local/staging/admin-benchmark.json"


def admin_get_endpoints():
    """(module, function name, request DTO class names) for every admin endpoint that accepts GET."""
    for path in sorted((FUNCTIONS / "api/admin").rglob("*.py")):
        source = path.read_text()
        for node in ast.walk(ast.parse(source)):
            if not isinstance(node, ast.FunctionDef):
                continue
            for decorator in node.decorator_list:
                if not (isinstance(decorator, ast.Call) and getattr(decorator.func, "id", "") == "admin_endpoint"):
                    continue
                methods = next(ast.literal_eval(k.value) for k in decorator.keywords if k.arg == "methods")
                if "GET" in methods:
                    module = ".".join(path.relative_to(FUNCTIONS).with_suffix("").parts)
                    yield module, node.name, re.findall(r"(\w+DTO)\.model_validate", ast.get_source_segment(source, node))


def parameters(module, name, dtos, sample):
    """Fill only the fields the endpoint's own request model declares."""
    values = {}
    for dto in dtos:
        for field, info in getattr(module, dto).model_fields.items():
            key = field.lower().replace("_", "")
            if key == "id":
                kind = "purchase" if "purchase" in name and "membership" not in name else (
                    "membership" if "member" in name else "event")
                values[info.alias or field] = sample[kind]
            elif key in sample:
                values[info.alias or field] = sample[key]
    return values


def test_admin_get_endpoints_on_the_full_corpus(tmp_path, monkeypatch, capsys):
    host, hub = os.environ["FIRESTORE_EMULATOR_HOST"], os.environ["FIREBASE_EMULATOR_HUB"]
    loader.validate_target(db.project, host)
    with build_opener(ProxyHandler({})).open(f"http://{hub}/emulators", timeout=5) as response:
        loader.validate_emulators(json.load(response), host)
    assert not loader._document_paths(db), "The benchmark needs an empty dedicated emulator"

    dataset = generator.generate(seed=42, as_of=date(2026, 11, 12), email_base="owner@example.com")
    monkeypatch.setattr(generator, "ROOT", tmp_path)
    output = tmp_path / ".local/staging/full"
    generator.write_export(dataset, output)
    records, manifest = loader.read_export(output)
    loader.load(records, project="demo-mcp-test", host=host, hub=hub)

    per_event = Counter(r["path"].split("/")[1] for r in records if "/participants_event/" in r["path"])
    busiest = per_event.most_common(1)[0][0]
    purchase = next(r for r in records if r["path"].startswith("purchases/") and r["data"].get("membership_ids"))
    member = purchase["data"]["membership_ids"][0]
    sample = dict(event=busiest, eventid=busiest, membership=member, membershipid=member,
                  purchase=purchase["path"].split("/")[1], purchaseid=purchase["path"].split("/")[1], year=2026)

    app = Flask("admin-benchmark")
    rows = []
    endpoints = list(admin_get_endpoints())
    for module_name, name, dtos in endpoints:
        module = importlib.import_module(module_name)
        handler = getattr(module, name)
        app.add_url_rule(f"/{name}", name, lambda handler=handler: handler(request), methods=["GET"])
    app.config["TESTING"] = True
    client = app.test_client()
    client.environ_base["HTTP_AUTHORIZATION"] = "Bearer synthetic-test-admin"

    for module_name, name, dtos in endpoints:
        query = parameters(importlib.import_module(module_name), name, dtos, sample)
        # Preserve the historical unfiltered purchase baseline, then measure the event-detail scope.
        variants = [(name, {} if name == "get_all_purchases" else query)]
        if name == "get_all_purchases":
            variants.append((name + ":event", {"event_id": busiest}))
        if name == "get_memberships":
            variants.append((name + ":all", {}))
        for case, query in variants:
            for _ in range(2):  # the second call is the warm one that is reported
                capsys.readouterr()
                response = client.get(f"/{name}", query_string=query)
                lines = [line for line in capsys.readouterr().out.splitlines() if '\"http_request_completed\"' in line]
            if name == "admin_get_all_events":
                payload = response.get_json()
                assert response.status_code == 200 and len(payload) == manifest["events"]
                assert {row["id"]: row["participantsCount"] for row in payload} == {
                    row["id"]: per_event[row["id"]] for row in payload}
            if name == "admin_get_event_by_id":
                assert response.status_code == 200
                assert response.get_json()["event"]["participantsCount"] == per_event[busiest]
            record = json.loads(lines[-1])
            rows.append(dict(endpoint=case, status=response.status_code, query=sorted(query),
                             reads=record["firestore_reads"], aggregations=record["firestore_aggregations"],
                             writes=record["firestore_writes"], ms=record["duration_ms"], bytes=len(response.data)))

    rows.sort(key=lambda row: (-row["reads"], -row["ms"]))
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(dict(members=manifest["members"], events=manifest["events"],
                                      documents=len(records), endpoints=rows), indent=1) + "\n")
    assert len(rows) == len(endpoints) + 2 and any(row["status"] == 200 for row in rows)
