"""东方财富 A 股、港股行情降级源，以及日报存给看板的行情快照。不联网：接口返回值是 2026-12-08 实测样本。"""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from _test_paths import REPO_ROOT  # noqa: F401 (also sets up sys.path)

import fetch_market_data  # noqa: E402
from fetch_market_data import eastmoney_secid, fetch_eastmoney_quotes, parse_eastmoney_quote  # noqa: E402
from generate_daily_report import save_market_snapshot  # noqa: E402

# 批量接口（fltt=2）返回的行，数值取自 2026-12-08 实测
MOUTAI = {"f2": 1502.0, "f3": -2.01, "f4": -30.88, "f12": "600519", "f13": 1, "f14": "贵州茅台",
          "f18": 1532.88, "f124": 1796717496}
TENCENT = {"f2": 349.4, "f3": 3.01, "f4": 10.2, "f12": "00700", "f13": 116, "f14": "腾讯控股",
           "f18": 339.2, "f124": 1796717290}
ITEMS = [
    {"ticker": "600519.SH", "market": "CN"},
    {"ticker": "00700.HK", "market": "HK"},
    {"ticker": "601088.SH", "market": "CN"},
    {"ticker": "NVDA", "market": "US"},
]


class EastmoneyTests(unittest.TestCase):
    def test_secid_by_exchange(self) -> None:
        self.assertEqual(eastmoney_secid("600519.SH", "CN"), "1.600519")
        self.assertEqual(eastmoney_secid("300750.SZ", "CN"), "0.300750")
        self.assertEqual(eastmoney_secid("700.HK", "HK"), "116.00700")
        self.assertIsNone(eastmoney_secid("NVDA", "US"))

    def test_parse_keeps_source_values_and_beijing_time(self) -> None:
        a = parse_eastmoney_quote("600519.SH", MOUTAI)
        self.assertEqual((a["price"], a["previousClose"], a["changesPercentage"]), (1502.0, 1532.88, -2.01))
        self.assertEqual(a["tradeDate"], "2026-12-08 16:11 北京时间")
        self.assertEqual(a["source"], "eastmoney")

    def test_suspended_or_missing_price_is_not_zero(self) -> None:
        self.assertIsNone(parse_eastmoney_quote("600519.SH", {**MOUTAI, "f2": "-"}))
        self.assertIsNone(parse_eastmoney_quote("600519.SH", {**MOUTAI, "f2": 0}))

    def test_one_request_for_the_whole_pool_and_rows_map_back(self) -> None:
        payload = {"data": {"diff": [TENCENT, MOUTAI, {**MOUTAI, "f12": "601088", "f2": "-"}]}}
        with mock.patch.object(fetch_market_data, "_eastmoney_get", return_value=payload) as get:
            quotes = fetch_eastmoney_quotes(ITEMS)
        get.assert_called_once()
        self.assertEqual(get.call_args.args[0]["secids"], "1.600519,116.00700,1.601088")
        self.assertEqual(sorted(q["symbol"] for q in quotes), ["00700.HK", "600519.SH"])  # 停牌那只不编价格

    def test_network_failure_returns_empty_instead_of_crashing(self) -> None:
        with mock.patch.object(fetch_market_data, "_eastmoney_get", side_effect=OSError("502")):
            self.assertEqual(fetch_eastmoney_quotes(ITEMS), [])

    def test_direct_connection_first_then_system_proxy(self) -> None:
        calls: list[bool] = []

        class FakeSession:
            def __init__(self) -> None:
                self.trust_env = True

            def get(self, *args, **kwargs):  # noqa: ANN002, ANN003
                calls.append(self.trust_env)
                if not self.trust_env:
                    raise OSError("direct blocked")
                response = mock.Mock()
                response.json.return_value = {"data": {"diff": [MOUTAI]}}
                return response

            def close(self) -> None:
                pass

        with mock.patch.object(fetch_market_data.requests, "Session", FakeSession):
            self.assertEqual(fetch_market_data._eastmoney_get({})["data"]["diff"], [MOUTAI])
        self.assertEqual(calls, [False, True])


class MarketSnapshotTests(unittest.TestCase):
    def test_snapshot_lands_where_the_board_reads_it(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "output").mkdir()
            data = {"quotes": [{"ticker": "600519.SH", "price": 1502.0, "changesPercentage": -2.01}], "meta": {}}
            path = save_market_snapshot(root, data)
            self.assertEqual(path, root / "output/daily-watch/market-data.json")
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), data)
            self.assertFalse(path.with_suffix(".json.tmp").exists())


if __name__ == "__main__":
    unittest.main()
