"""A deployed function imports only its own module; every function must therefore start on its own."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import subprocess
import sys

FUNCTIONS = Path(__file__).resolve().parents[3]
PROGRAM = """
import json, main
loaded = {name: module for module, names in main.EXPORTS.items() for name in names if name in vars(main)}
unready = [name for name in loaded if not hasattr(getattr(main, name), '__firebase_endpoint__')]
deployable = sorted(name for name, value in vars(main).items() if hasattr(value, '__firebase_endpoint__'))
print(json.dumps(dict(exports=main.EXPORTS, loaded=sorted(loaded), unready=unready, deployable=deployable)))
"""


def start(target=None, **extra):
    env = {key: value for key, value in os.environ.items() if key not in ("FUNCTION_TARGET", "K_SERVICE", "ADMIN_PORT")}
    if target:
        env.update(FUNCTION_TARGET=target, K_SERVICE=target.replace("_", "-"))
    env.update(extra)
    result = subprocess.run([sys.executable, "-c", PROGRAM], cwd=FUNCTIONS, env=env, capture_output=True,
                            text=True, timeout=60)
    assert result.returncode == 0, f"{target}: {result.stderr[-2000:]}"
    return json.loads(result.stdout.strip().splitlines()[-1])


def test_every_function_starts_alone_with_only_its_module():
    full = start()
    exports = full["exports"]
    names = [name for row in exports.values() for name in row]
    assert full["loaded"] == sorted(names) and len(set(names)) == len(names) and not full["unready"]
    # Firebase deploys every function bound in main: the table must account for each one.
    assert full["deployable"] == sorted(names)

    def alone(item):
        module, name = item
        result = start(name)
        assert result["loaded"] == sorted(exports[module]) and not result["unready"], name
        assert result["deployable"] == sorted(exports[module]), name

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(alone, [(module, name) for module, row in exports.items() for name in row]))


def test_discovery_and_unknown_targets_load_every_function():
    everything = start()["loaded"]
    assert start("not_a_function")["loaded"] == everything
    # Firebase CLI discovery must see the whole backend even if the platform variables are present.
    assert start("get_all_events", ADMIN_PORT="8087")["loaded"] == everything
    # Without a Cloud Run service name this is not a deployed function.
    assert start(FUNCTION_TARGET="get_all_events")["loaded"] == everything
