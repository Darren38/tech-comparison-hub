"""Every Python tool: no name that is used but never defined or imported anywhere in its file (Version 44).

Version 43 called carry() in tools/auto_devices.py and tools/fetch_official.py without importing it. Both files compiled,
so nothing failed until the scheduled jobs ran them on GitHub, where they crashed quietly for five days (the steps carry
on after an error). This check reads each file's syntax tree and lists a name that is loaded but bound nowhere in the
file (no import, def, class, assignment, argument, loop or except target) and isn't a Python builtin. It needs nothing
outside Python's standard library and doesn't run the tools.

    python tests/undefined_names.py            exit 1 and list them, or print the number of files checked
"""
from __future__ import annotations

import ast
import builtins
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KNOWN = set(dir(builtins)) | {"__file__", "__name__", "__doc__", "__spec__", "__builtins__", "__annotations__"}
# Known and left as they are, with the reason. Nothing else may be added without one.
ACCEPTED = {
    ("tools/v6-import/apply_decisions.py", "sentence_re"): "one-off Version 6 import script, not run since; sentence_re lives in price_find2.py",
}


def bound(tree: ast.AST) -> set[str]:
    names: set[str] = set()
    for n in ast.walk(tree):
        if isinstance(n, (ast.Import, ast.ImportFrom)):
            names |= {(a.asname or a.name).split(".")[0] for a in n.names}
        elif isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            names.add(n.name)
        elif isinstance(n, ast.Name) and isinstance(n.ctx, (ast.Store, ast.Del)):
            names.add(n.id)
        elif isinstance(n, ast.arg):
            names.add(n.arg)
        elif isinstance(n, ast.ExceptHandler) and n.name:
            names.add(n.name)
        elif isinstance(n, (ast.Global, ast.Nonlocal)):
            names |= set(n.names)
        elif isinstance(n, ast.MatchAs) and n.name:
            names.add(n.name)
        elif isinstance(n, ast.alias) and n.name == "*":
            names.add("*")
    return names


def check(path: Path) -> list[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    have = bound(tree)
    if "*" in have:          # a star import can bind anything
        return []
    seen = {}
    for n in ast.walk(tree):
        if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load) and n.id not in have and n.id not in KNOWN:
            if (path.relative_to(ROOT).as_posix(), n.id) not in ACCEPTED:
                seen.setdefault(n.id, n.lineno)
    return [f"{path.relative_to(ROOT).as_posix()}:{line}: '{name}' is used but never defined or imported" for name, line in seen.items()]


def main() -> int:
    files = sorted(p for d in ("tools", "tests", "release-tools") for p in (ROOT / d).rglob("*.py") if "__pycache__" not in p.parts)
    problems = [msg for f in files for msg in check(f)]
    for msg in problems:
        print(msg)
    print(f"{len(files)} Python files checked, {len(problems)} undefined name(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
