"""Windows 用户用记事本改股票池和配置时，文件可能是 GBK、UTF-16 或带 BOM 的 UTF-8。"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/daily-watch/scripts"))

from fetch_market_data import parse_watchlist  # noqa: E402
from workspace_paths import read_user_text  # noqa: E402

STARTER = (
    Path(__file__).resolve().parents[1]
    / "tools/daily-watch/config-examples/daily-watchlist.watchlist.starter.md"
)


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig", "utf-16", "gb18030"])
def test_watchlist_reads_in_common_windows_encodings(tmp_path: Path, encoding: str) -> None:
    target = tmp_path / "watchlist.md"
    target.write_bytes(STARTER.read_text(encoding="utf-8").encode(encoding))
    rows = parse_watchlist(target)
    assert len(rows) == 17
    catl = next(row for row in rows if row["ticker"] == "300750.SZ")
    assert catl["name"] == "宁德时代"
    assert catl["hypothesis"] == "H0"


def test_unreadable_file_gives_chinese_hint(tmp_path: Path) -> None:
    target = tmp_path / "bad.yaml"
    target.write_bytes(b"\x81\xff\xfe\x00bad")
    with pytest.raises(ValueError, match="UTF-8"):
        read_user_text(target)
