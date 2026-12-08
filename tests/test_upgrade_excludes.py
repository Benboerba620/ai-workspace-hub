from __future__ import annotations

import importlib.util
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("upgrade_workspace", REPO_ROOT / "system" / "scripts" / "upgrade_workspace.py")
assert SPEC and SPEC.loader
UPGRADE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(UPGRADE)


class UpgradeExcludesTest(unittest.TestCase):
    def test_sibling_project_clones_are_never_treated_as_managed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp)
            (source / "tools" / "daily-watch").mkdir(parents=True)
            (source / "tools" / "daily-watch" / "run.py").write_text("x", encoding="utf-8")
            (source / "tools" / "value-reversion" / "avr").mkdir(parents=True)
            (source / "tools" / "value-reversion" / "avr" / "main.py").write_text("x", encoding="utf-8")
            (source / "tools" / "ai-signal" / "scripts").mkdir(parents=True)
            (source / "tools" / "ai-signal" / "scripts" / "prepare_digest.py").write_text("x", encoding="utf-8")
            paths = [p.as_posix() for p in UPGRADE.expand_source_paths(source, ["tools/**"])]
        self.assertEqual(paths, ["tools/daily-watch/run.py"])


if __name__ == "__main__":
    unittest.main()
