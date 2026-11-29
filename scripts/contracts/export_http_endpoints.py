"""Inventory exported HTTP functions without importing application code or SDKs."""
import argparse
import ast
from collections import Counter
import json
from pathlib import Path
import sys


HTTP_DECORATORS = {
    "api.decorators.public_endpoint", "api.decorators.admin_endpoint",
    "api.decorators.member_endpoint", "firebase_functions.https_fn.on_request",
}


def _imports(tree):
    bindings = {}
    for node in tree.body:
        if isinstance(node, ast.ImportFrom):
            for name in node.names:
                bindings[name.asname or name.name] = f"{node.module}.{name.name}"
        elif isinstance(node, ast.Import):
            for name in node.names:
                bindings[name.asname or name.name.split(".")[0]] = name.name if name.asname else name.name.split(".")[0]
    return bindings


def _qualified(node, bindings):
    if isinstance(node, ast.Call):
        return _qualified(node.func, bindings)
    if isinstance(node, ast.Name):
        return bindings.get(node.id, node.id)
    if isinstance(node, ast.Attribute):
        return f"{_qualified(node.value, bindings)}.{node.attr}"
    return ""


def _bound_names(tree):
    def bindings(node):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            yield node.name
            return  # Function/class locals do not replace module bindings.
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            for item in node.names:
                yield item.asname or (item.name.split(".")[0] if isinstance(node, ast.Import) else item.name)
            return
        if isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Store, ast.Del)):
            yield node.id
        for child in ast.iter_child_nodes(node):
            yield from bindings(child)

    return Counter(bindings(tree))


def _assert_single_binding(tree, names):
    counts = _bound_names(tree)
    if any(counts[name] != 1 for name in names):
        raise ValueError("Rebound API function or decorator")


def _export_table(main):
    """The literal `EXPORTS = {module: (function, ...)}` table of main.py; anything computed is refused."""
    tables = [node.value for node in main.body if isinstance(node, ast.Assign)
              and [getattr(target, "id", None) for target in node.targets] == ["EXPORTS"]]
    if len(tables) != 1 or not isinstance(tables[0], ast.Dict):
        raise ValueError("main.py must define one literal export table")
    keys = [ast.literal_eval(key) for key in tables[0].keys]
    rows = [ast.literal_eval(value) for value in tables[0].values]
    names = [name for row in rows if isinstance(row, tuple) for name in row]
    if (len(set(keys)) != len(keys) or not all(isinstance(row, tuple) for row in rows)
            or not all(isinstance(name, str) and name.isidentifier() for name in names)
            or len(set(names)) != len(names)):
        raise ValueError("Unsupported export table")
    return dict(zip(keys, rows))


def _assert_table_is_the_only_export_path(main):
    """Firebase deploys every function bound in main.py, so nothing may reach it except through the literal table:
    no api import, and no use of EXPORTS other than the one assignment and the loader's reads."""
    reads = set()
    for node in ast.walk(main):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "items":
            reads.add(id(node.func.value))
        elif isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Load):
            reads.add(id(node.value))
        elif isinstance(node, ast.Call) and getattr(node.func, "id", None) == "list" and len(node.args) == 1:
            reads.add(id(node.args[0]))  # a copy of the module names
    for node in ast.walk(main):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            imported = [getattr(node, "module", None) or ""] + [item.name for item in node.names]
            if getattr(node, "level", 0) or any(name.split(".")[0] in {"api", "triggers"} for name in imported):
                raise ValueError("Functions are exported only through the table")
        elif (isinstance(node, ast.Name) and node.id == "EXPORTS" and isinstance(node.ctx, ast.Load)
                and id(node) not in reads):
            raise ValueError("The export table cannot be modified or passed around")
        elif isinstance(node, ast.Subscript) and isinstance(node.ctx, (ast.Store, ast.Del)):
            if getattr(node.value, "id", None) == "EXPORTS":
                raise ValueError("The export table cannot be modified or passed around")


def export_http_endpoints(root: Path) -> set[str]:
    functions = root / "mcp-backend/functions"
    main = ast.parse((functions / "main.py").read_text())
    exported = set()
    _assert_table_is_the_only_export_path(main)
    for module, names in _export_table(main).items():
        if not module.startswith("api."):
            continue
        source = functions.joinpath(*module.split(".")).with_suffix(".py")
        tree = ast.parse(source.read_text())
        bindings = _imports(tree)
        endpoints = {
            item.name for item in tree.body
            if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef))
            and any(_qualified(decorator, bindings) in HTTP_DECORATORS for decorator in item.decorator_list)
        }
        decorator_bindings = {
            name for name, qualified in bindings.items()
            if qualified in HTTP_DECORATORS or qualified == "firebase_functions.https_fn"
        }
        _assert_single_binding(tree, endpoints | decorator_bindings)
        exported.update(set(names) & endpoints)
    # main.py binds the exports only through the table's loader: a second, static binding would shadow it.
    if _bound_names(main).keys() & exported:
        raise ValueError("Rebound API function or decorator")
    _assert_single_binding(main, {"EXPORTS"})
    return exported


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(sorted(export_http_endpoints(args.root))))
    except (OSError, SyntaxError, ValueError) as error:
        # SyntaxError text may contain a source line; never echo application values.
        print(f"API inventory rejected: {type(error).__name__}", file=sys.stderr)
        sys.exit(1)
