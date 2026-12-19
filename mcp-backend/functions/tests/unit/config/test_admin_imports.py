"""Admin reads start and serve their first request without unrelated provider SDKs."""
import os
from pathlib import Path
import subprocess
import sys

import pytest


FUNCTIONS = Path(__file__).resolve().parents[3]


def run_isolated(program, target=None):
    env = {
        "PATH": os.environ["PATH"],
        "MCP_ENV": "test",
        "GCLOUD_PROJECT": "demo-mcp-test",
        "GOOGLE_CLOUD_PROJECT": "demo-mcp-test",
        "STORAGE_BUCKET": "demo-mcp-test.appspot.com",
        "FIRESTORE_EMULATOR_HOST": "127.0.0.1:8080",
        "FIREBASE_AUTH_EMULATOR_HOST": "127.0.0.1:9099",
        "STORAGE_EMULATOR_HOST": "127.0.0.1:9199",
        "PUBSUB_EMULATOR_HOST": "127.0.0.1:8085",
    }
    if target:
        env.update(FUNCTION_TARGET=target, K_SERVICE=target.replace("_", "-"))
    result = subprocess.run(
        [sys.executable, "-c", program], cwd=FUNCTIONS, env=env,
        capture_output=True, text=True, timeout=30,
    )
    assert result.returncode == 0, result.stderr[-4000:]


@pytest.mark.parametrize("target,module,service,repository,reader", [
    ("admin_get_all_events", "api.admin.events_api", "events_service", "event_repository", "stream_models"),
    ("get_all_purchases", "api.admin.purchases_api", "purchases_service", "purchase_repository", "stream_models"),
    ("get_memberships", "api.admin.members_api", "memberships_service", "membership_repository", "list"),
])
def test_first_admin_read_does_not_load_write_providers(target, module, service, repository, reader):
    run_isolated(f'''
import importlib, importlib.abc, sys
blocked = ("mailersend", "paypalserversdk", "weasyprint", "reportlab")
class NoWriteProviders(importlib.abc.MetaPathFinder):
    def find_spec(self, fullname, path=None, target=None):
        assert not any(fullname == name or fullname.startswith(name + ".") for name in blocked), fullname
sys.meta_path.insert(0, NoWriteProviders())
import main
from firebase_admin import auth
from flask import Flask, request
api = importlib.import_module({module!r})
repository = getattr(getattr(api, {service!r}), {repository!r})
setattr(repository, {reader!r}, lambda: [])
auth.verify_id_token = lambda token: {{"admin": True, "uid": "admin-import-test"}}
app = Flask("admin-import-test")
with app.test_request_context("/", headers={{"Authorization": "Bearer test"}}):
    response = app.make_response(getattr(main, {target!r})(request))
    assert response.status_code == 200, response.get_data(as_text=True)
    assert response.get_json() == []
assert not any(name in sys.modules for name in blocked)
''', target=target)


@pytest.mark.parametrize("target,loaded", [
    ("send_ticket", True), ("send_omaggio_emails", True), ("on_participant_created", True),
    ("process_send_location_job", True),
    ("send_location", False), ("get_participants_by_event", False), ("on_membership_created", False),
    ("process_analytics_rebuild_job", False), ("create_order_event", False),
])
def test_only_functions_that_render_tickets_load_the_pdf_libraries_at_startup(target, loaded):
    run_isolated(f'''
import sys
import main
assert ("weasyprint" in sys.modules) is {loaded}
''', target=target)


@pytest.mark.parametrize("package,expected", [
    ("services.events", {
        "DocumentsService": "documents_service", "StoredDocument": "documents_service",
        "EventsService": "events_service", "LocationService": "location_service",
        "ParticipantsService": "participants_service", "TicketDocument": "ticket_service",
        "TicketService": "ticket_service",
    }),
    ("services.payments", {
        "DiscountCodeAdminService": "discount_code_admin_service",
        "DiscountCodeService": "discount_code_service", "EventPaymentService": "event_payment_service",
        "capture_order_event_service": "event_payment_service",
        "create_order_event_service": "event_payment_service", "PurchasesService": "purchases_service",
    }),
])
def test_service_packages_keep_all_existing_public_exports(package, expected):
    run_isolated(f'''
import importlib
package = importlib.import_module({package!r})
expected = {expected!r}
assert set(package.__all__) == set(expected)
assert set(expected) <= set(dir(package))
for name, module in expected.items():
    namespace = {{}}
    exec("from " + package.__name__ + " import " + name, namespace)
    direct = getattr(importlib.import_module(package.__name__ + "." + module), name)
    assert namespace[name] is direct
    assert getattr(package, name) is direct
namespace = {{}}
exec("from " + package.__name__ + " import *", namespace)
assert all(namespace[name] is getattr(package, name) for name in expected)
try:
    package.unknown_export
except AttributeError:
    pass
else:
    raise AssertionError("Unknown exports must raise AttributeError")
''')
