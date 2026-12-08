from __future__ import annotations

import argparse
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from io import StringIO
from pathlib import Path
from threading import Lock
from typing import Any, Iterable

import requests
import yaml
from dotenv import dotenv_values
from workspace_paths import (
    read_user_text,
    find_workspace_root,
    resolve_config_dir,
    resolve_config_path,
    resolve_env_path,
    resolve_watchlist_path,
)

# Windows 控制台可能默认 cp1252/GBK，统一 UTF-8 输出避免中文触发 UnicodeEncodeError
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

FMP_BASE_URL = "https://financialmodelingprep.com/api/v3"
DEFAULT_TIMEOUT = 20
DEFAULT_THRESHOLDS = {
    "large_cap_move": 3.0,
    "small_cap_move": 7.0,
}
REQUIRED_WATCHLIST_COLUMNS = ("ticker", "name", "market", "market cap", "category")
OPTIONAL_WATCHLIST_COLUMNS = ("tier", "hypothesis", "notes")
CN_SUFFIXES = (".SH", ".SZ")
HK_SUFFIX = ".HK"
YFINANCE_IMPORT_WARNING_LOCK = Lock()
_YFINANCE_IMPORT_WARNING_EMITTED = False


def log(message: str) -> None:
    print(message, file=sys.stderr, flush=True)

def load_config(config_path: Path) -> dict[str, Any]:
    data = yaml.safe_load(read_user_text(config_path)) or {}
    if not isinstance(data, dict):
        raise ValueError(f"Expected a mapping in {config_path}")
    return data


def load_env_file(env_path: Path) -> None:
    raw_text = read_user_text(env_path)
    parsed = dotenv_values(stream=StringIO(raw_text))
    for key, value in parsed.items():
        if value is not None and key not in os.environ:
            os.environ[key] = value


def usable_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value or value.lower().startswith("your_"):
        return ""
    return value


def load_env(env_path: Path) -> dict[str, str]:
    if env_path.is_file():
        load_env_file(env_path)
    else:
        log(f"Warning: {env_path} not found")
    return {
        "FMP_API_KEY": usable_env("FMP_API_KEY"),
        "TUSHARE_TOKEN": usable_env("TUSHARE_TOKEN"),
        "FINNHUB_API_KEY": usable_env("FINNHUB_API_KEY"),
        "EOD_API_KEY": usable_env("EOD_API_KEY"),
        "ENABLE_YFINANCE": os.environ.get("ENABLE_YFINANCE", "").strip(),
    }


def normalize_header(value: str) -> str:
    return re.sub(r"\s+", " ", value.strip().lower())


def parse_markdown_row(line: str) -> list[str] | None:
    stripped = line.strip()
    if not stripped.startswith("|") or not stripped.endswith("|"):
        return None
    return [cell.strip() for cell in stripped.strip("|").split("|")]


def is_separator_row(cells: Iterable[str]) -> bool:
    return all(re.fullmatch(r":?-{3,}:?", cell.replace(" ", "")) for cell in cells)


def parse_watchlist(watchlist_path: Path) -> list[dict[str, str]]:
    if not watchlist_path.is_file():
        raise FileNotFoundError(f"Watchlist file not found: {watchlist_path}")

    entries: list[dict[str, str]] = []
    headers: list[str] | None = None

    for line_number, line in enumerate(read_user_text(watchlist_path).splitlines(keepends=True), start=1):
        cells = parse_markdown_row(line)
        if cells is None:
            headers = None
            continue

        normalized = [normalize_header(cell) for cell in cells]
        if headers is None:
            if all(column in normalized for column in REQUIRED_WATCHLIST_COLUMNS):
                headers = list(normalized)
            continue

        if is_separator_row(cells):
            continue

        if len(cells) != len(headers):
            log(
                f"Warning: skipping malformed watchlist row at {watchlist_path}:{line_number}"
            )
            continue

        row = dict(zip(headers, cells))
        ticker = row["ticker"].strip().upper()
        if not ticker:
            continue

        entries.append(
            {
                "ticker": ticker,
                "name": row["name"].strip(),
                "market": row["market"].strip(),
                "market_cap": row["market cap"].strip(),
                "category": row["category"].strip(),
                "tier": row.get("tier", "").strip().upper(),
                "hypothesis": row.get("hypothesis", "").strip(),
                "notes": row.get("notes", "").strip(),
            }
        )

    if not entries:
        log(f"Warning: no watchlist entries found in {watchlist_path}")
    return entries


def chunked(items: list[str], size: int) -> list[list[str]]:
    return [items[index : index + size] for index in range(0, len(items), size)]


def parse_float(value: Any) -> float | None:
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return float(value)

    text = (
        str(value)
        .strip()
        .replace("%", "")
        .replace(",", "")
        .replace("$", "")
    )
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def request_json(url: str) -> Any:
    response = requests.get(url, timeout=DEFAULT_TIMEOUT)
    response.raise_for_status()
    return response.json()


def fetch_fmp_quote_batch(tickers: list[str], api_key: str) -> list[dict[str, Any]]:
    joined = ",".join(tickers)
    url = f"{FMP_BASE_URL}/quote/{joined}?apikey={api_key}"
    payload = request_json(url)
    if isinstance(payload, list):
        return payload
    log(f"Warning: unexpected FMP quote response for {joined}: {payload}")
    return []


def fetch_fmp_quotes(tickers: list[str], api_key: str, max_workers: int) -> list[dict[str, Any]]:
    if not tickers:
        return []
    if not api_key:
        log("Warning: FMP_API_KEY not set, skipping FMP quote requests")
        return []

    quotes: list[dict[str, Any]] = []
    batches = chunked(tickers, 50)
    with ThreadPoolExecutor(max_workers=min(max_workers, len(batches))) as executor:
        futures = {
            executor.submit(fetch_fmp_quote_batch, batch, api_key): batch for batch in batches
        }
        for future in as_completed(futures):
            batch = futures[future]
            try:
                quotes.extend(future.result())
            except Exception as exc:  # noqa: BLE001
                log(f"Warning: failed to fetch FMP quotes for {','.join(batch)}: {exc}")
    return quotes


def load_tushare_client(token: str) -> Any | None:
    if not token:
        return None
    try:
        import tushare as ts  # type: ignore
    except ImportError as exc:
        log(f"Warning: tushare is not installed, skipping CN/HK quotes: {exc}")
        return None

    try:
        return ts.pro_api(token)
    except Exception as exc:  # noqa: BLE001
        log(f"Warning: failed to initialize tushare client: {exc}")
        return None


def fetch_tushare_quote(client: Any, ticker: str) -> dict[str, Any] | None:
    end_date = date.today()
    # 14-day window (aligned with fetch_tushare_profile's daily_basic window)
    # so long market holidays such as Spring Festival still contain a session.
    start_date = end_date - timedelta(days=14)
    start_text = start_date.strftime("%Y%m%d")
    end_text = end_date.strftime("%Y%m%d")
    try:
        if ticker.endswith(CN_SUFFIXES):
            frame = client.daily(ts_code=ticker, start_date=start_text, end_date=end_text)
        elif ticker.endswith(HK_SUFFIX):
            frame = client.hk_daily(ts_code=ticker, start_date=start_text, end_date=end_text)
        else:
            return None
    except Exception as exc:  # noqa: BLE001
        log(f"Warning: tushare request failed for {ticker}: {exc}")
        return None

    if frame is None or frame.empty:
        log(f"Warning: tushare returned no data for {ticker}")
        return None

    latest = frame.sort_values("trade_date", ascending=False).iloc[0]
    return {
        "symbol": ticker,
        "price": parse_float(latest.get("close")),
        "change": parse_float(latest.get("change")),
        "changesPercentage": parse_float(latest.get("pct_chg")),
        "previousClose": parse_float(latest.get("pre_close")),
        "open": parse_float(latest.get("open")),
        "dayHigh": parse_float(latest.get("high")),
        "dayLow": parse_float(latest.get("low")),
        "volume": parse_float(latest.get("vol")),
        "tradeDate": str(latest.get("trade_date", "")),
        "source": "tushare",
    }


def fetch_tushare_quotes(
    tickers: list[str], token: str, max_workers: int
) -> list[dict[str, Any]]:
    if not tickers:
        return []
    if not token:
        log("Warning: TUSHARE_TOKEN not set, skipping CN/HK quotes")
        return []

    client = load_tushare_client(token)
    if client is None:
        return []

    quotes: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=min(max_workers, len(tickers))) as executor:
        futures = {executor.submit(fetch_tushare_quote, client, ticker): ticker for ticker in tickers}
        for future in as_completed(futures):
            ticker = futures[future]
            try:
                payload = future.result()
                if payload:
                    quotes.append(payload)
            except Exception as exc:  # noqa: BLE001
                log(f"Warning: failed to fetch tushare quote for {ticker}: {exc}")
    return quotes


# --- Fallback data sources ---
# Used when FMP doesn't return a ticker (rate-limited, symbol not covered, etc.).
# Eastmoney (A/HK, no key) first fetches all missing A/HK tickers in ONE request;
# then per ticker: Nasdaq (US, no key) -> Finnhub -> EOD -> yfinance.

EOD_MARKET_SUFFIX = {"HK": "HK", "KR": "KO", "FI": "HE"}

# Market suffixes that may safely be stripped from a ticker before querying a
# fallback source. Share-class suffixes (BRK.B, BF.B, ...) are NOT in this set:
# stripping them would query a different symbol entirely (e.g. BF.B -> BF,
# which is another listed company) and could attach the wrong quote.
KNOWN_MARKET_SUFFIXES = {"SH", "SZ", "SS", "HK", "T", "KS", "KQ", "KO", "HE", "TW"}

# Yahoo Finance uses different suffixes for some exchanges.
YFINANCE_SUFFIX_MAP = {".SH": ".SS"}


def strip_market_suffix(ticker: str) -> str:
    """Strip a known market suffix (601857.SH -> 601857); keep anything else."""
    base, sep, suffix = ticker.rpartition(".")
    if sep and base and suffix.upper() in KNOWN_MARKET_SUFFIXES:
        return base
    return ticker


def to_yfinance_symbol(ticker: str) -> str:
    for suffix, replacement in YFINANCE_SUFFIX_MAP.items():
        if ticker.upper().endswith(suffix):
            return ticker[: -len(suffix)] + replacement
    return ticker


def fetch_nasdaq_quote(ticker: str, market: str) -> dict[str, Any] | None:
    if market.strip().upper() != "US":
        return None
    symbol = strip_market_suffix(ticker).upper()
    url = f"https://api.nasdaq.com/api/quote/{symbol}/info?assetclass=stocks"
    try:
        response = requests.get(
            url,
            timeout=DEFAULT_TIMEOUT,
            headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"},
        )
        response.raise_for_status()
        payload = response.json()
        data = payload.get("data") if isinstance(payload, dict) else None
        primary = data.get("primaryData") if isinstance(data, dict) else None
        if not isinstance(primary, dict):
            return None
        close = parse_float(primary.get("lastSalePrice"))
        change = parse_float(primary.get("netChange"))
        change_pct = parse_float(primary.get("percentageChange"))
        if close is None:
            return None
        previous_close = round(close - change, 6) if change is not None else None
        return {
            "symbol": ticker,
            "price": close,
            "change": change,
            "changesPercentage": change_pct,
            "previousClose": previous_close,
            "open": None,
            "dayHigh": None,
            "dayLow": None,
            "volume": parse_float(primary.get("volume")),
            "tradeDate": primary.get("lastTradeTimestamp", ""),
            "source": "nasdaq",
        }
    except Exception as exc:  # noqa: BLE001
        log(f"Warning: Nasdaq fallback failed for {ticker}: {exc}")
        return None


def fetch_finnhub_quote(ticker: str, api_key: str) -> dict[str, Any] | None:
    url = f"https://finnhub.io/api/v1/quote?symbol={ticker}&token={api_key}"
    try:
        payload = request_json(url)
    except Exception as exc:  # noqa: BLE001
        log(f"Warning: finnhub fallback failed for {ticker}: {exc}")
        return None
    if not isinstance(payload, dict):
        return None
    price = parse_float(payload.get("c"))
    if price in (None, 0, 0.0):
        return None
    return {
        "symbol": ticker,
        "price": price,
        "change": parse_float(payload.get("d")),
        "changesPercentage": parse_float(payload.get("dp")),
        "previousClose": parse_float(payload.get("pc")),
        "open": parse_float(payload.get("o")),
        "dayHigh": parse_float(payload.get("h")),
        "dayLow": parse_float(payload.get("l")),
        "volume": None,
        "tradeDate": str(payload.get("t", "")),
        "source": "finnhub",
    }


def fetch_eod_quote(ticker: str, market: str, api_key: str) -> dict[str, Any] | None:
    suffix = EOD_MARKET_SUFFIX.get(market.strip().upper())
    if not suffix:
        return None
    symbol = strip_market_suffix(ticker)
    # Use the EOD endpoint instead of real-time. EODHD's free account currently
    # includes up to one year of EOD history (20 calls/day). This path uses
    # dated daily bars, not live/delayed quotes. A 14-day slice normally contains
    # at least two sessions and keeps the response small without relying on an
    # undocumented `limit` parameter.
    start_date = (date.today() - timedelta(days=14)).isoformat()
    url = (
        f"https://eodhd.com/api/eod/{symbol}.{suffix}"
        f"?api_token={api_key}&fmt=json&period=d&order=d&from={start_date}"
    )
    try:
        payload = request_json(url)
    except Exception as exc:  # noqa: BLE001
        log(f"Warning: eod fallback failed for {ticker}: {exc}")
        return None
    if not isinstance(payload, list) or not payload or not isinstance(payload[0], dict):
        return None
    latest = payload[0]
    previous = payload[1] if len(payload) > 1 and isinstance(payload[1], dict) else {}
    price = parse_float(latest.get("close"))
    previous_close = parse_float(previous.get("close"))
    if price is None:
        return None
    change = price - previous_close if previous_close is not None else None
    change_pct = (
        change / previous_close * 100
        if change is not None and previous_close
        else None
    )
    return {
        "symbol": ticker,
        "price": price,
        "change": change,
        "changesPercentage": change_pct,
        "previousClose": previous_close,
        "open": parse_float(latest.get("open")),
        "dayHigh": parse_float(latest.get("high")),
        "dayLow": parse_float(latest.get("low")),
        "volume": parse_float(latest.get("volume")),
        "tradeDate": str(latest.get("date", "")),
        "source": "eod",
    }


def fetch_yfinance_quote(ticker: str) -> dict[str, Any] | None:
    try:
        import yfinance as yf  # type: ignore
    except ImportError:
        global _YFINANCE_IMPORT_WARNING_EMITTED
        with YFINANCE_IMPORT_WARNING_LOCK:
            if not _YFINANCE_IMPORT_WARNING_EMITTED:
                log(
                    "Warning: ENABLE_YFINANCE is set but yfinance is not installed; "
                    f"run `{sys.executable} -m pip install yfinance` or disable ENABLE_YFINANCE"
                )
                _YFINANCE_IMPORT_WARNING_EMITTED = True
        return None
    try:
        hist = yf.Ticker(to_yfinance_symbol(ticker)).history(period="5d", auto_adjust=False)
        if hist is None or hist.empty:
            return None
        latest = hist.iloc[-1]
        prev_close = float(hist.iloc[-2]["Close"]) if len(hist) >= 2 else None
        close = float(latest["Close"])
        change = (close - prev_close) if prev_close is not None else None
        change_pct = (
            change / prev_close * 100
            if change is not None and prev_close
            else None
        )
        return {
            "symbol": ticker,
            "price": close,
            "change": change,
            "changesPercentage": change_pct,
            "previousClose": prev_close,
            "open": float(latest["Open"]),
            "dayHigh": float(latest["High"]),
            "dayLow": float(latest["Low"]),
            "volume": float(latest["Volume"]),
            "tradeDate": str(latest.name.date()),
            "source": "yfinance",
        }
    except Exception as exc:  # noqa: BLE001
        log(f"Warning: yfinance fallback failed for {ticker}: {exc}")
        return None


EASTMONEY_BATCH_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get"
# fltt=2：价格直接是元/港元。f2 最新价、f3 涨跌幅（%）、f4 涨跌额、f12 代码、f13 市场、f14 名称、f18 昨收、f124 行情时间（Unix 秒）
EASTMONEY_FIELDS = "f2,f3,f4,f12,f13,f14,f18,f124"
CHINA_TZ = timezone(timedelta(hours=8))


def eastmoney_secid(ticker: str, market: str) -> str | None:
    """A 股、港股代码换成东方财富的 secid：上交所 1.xxx，深交所/北交所 0.xxx，港股 116.xxxxx。"""
    code, _, suffix = ticker.strip().upper().partition(".")
    if market.strip().upper() == "HK" or suffix == "HK":
        return f"116.{code.zfill(5)}" if code.isdigit() else None
    if not code.isdigit():
        return None
    if suffix == "SH":
        return f"1.{code}"
    if suffix in ("SZ", "BJ"):
        return f"0.{code}"
    return None


def _eastmoney_get(params: dict[str, str]) -> Any:
    # 东方财富拒绝境外 IP：开着全局代理时会 502。先直连，直连失败再走系统代理。
    headers = {"User-Agent": "Mozilla/5.0"}
    last_error: Exception | None = None
    for trust_env in (False, True):
        session = requests.Session()
        session.trust_env = trust_env
        try:
            response = session.get(EASTMONEY_BATCH_URL, params=params, headers=headers, timeout=DEFAULT_TIMEOUT)
            response.raise_for_status()
            return response.json()
        except Exception as exc:  # noqa: BLE001
            last_error = exc
        finally:
            session.close()
    raise last_error or RuntimeError("Eastmoney request failed")


def parse_eastmoney_quote(ticker: str, row: dict[str, Any]) -> dict[str, Any] | None:
    def num(key: str) -> float | None:
        value = row.get(key)
        return float(value) if isinstance(value, (int, float)) else None

    price = num("f2")
    if price is None or price <= 0:  # 停牌或没开盘时东方财富返回 "-"，不当成 0 元
        return None
    stamp = row.get("f124")
    trade_date = (
        datetime.fromtimestamp(stamp, CHINA_TZ).strftime("%Y-%m-%d %H:%M 北京时间")
        if isinstance(stamp, (int, float)) and stamp > 0 else ""
    )
    return {
        "symbol": ticker,
        "name": row.get("f14") or "",
        "price": price,
        "change": num("f4"),
        "changesPercentage": num("f3"),
        "previousClose": num("f18"),
        "open": None,
        "dayHigh": None,
        "dayLow": None,
        "volume": None,
        "tradeDate": trade_date,
        "source": "eastmoney",
    }


def fetch_eastmoney_quotes(items: list[dict[str, str]]) -> list[dict[str, Any]]:
    """A 股、港股免费行情（东方财富公开接口，AKShare 底层也用它），不用 key，盘中是最新价。

    整个股票池只发一次请求：逐只请求太频繁，东方财富会临时封 IP。
    """
    wanted: dict[str, str] = {}
    for item in items:
        secid = eastmoney_secid(item["ticker"], item.get("market", ""))
        if secid:
            wanted[secid] = item["ticker"]
    if not wanted:
        return []
    try:
        payload = _eastmoney_get({"fltt": "2", "secids": ",".join(wanted), "fields": EASTMONEY_FIELDS})
    except Exception as exc:  # noqa: BLE001
        log(f"Warning: Eastmoney quotes failed for {len(wanted)} A/HK ticker(s): {exc}")
        return []
    data = payload.get("data") if isinstance(payload, dict) else None
    rows = data.get("diff") if isinstance(data, dict) else None
    if isinstance(rows, dict):
        rows = list(rows.values())
    quotes: list[dict[str, Any]] = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        ticker = wanted.get(f"{row.get('f13')}.{row.get('f12')}")
        quote = parse_eastmoney_quote(ticker, row) if ticker else None
        if quote:
            quotes.append(quote)
    return quotes


def fetch_fallback_quote(item: dict[str, str], env: dict[str, str]) -> dict[str, Any] | None:
    ticker = item["ticker"]
    market = item.get("market", "")
    market_upper = market.strip().upper()

    quote = fetch_nasdaq_quote(ticker, market)
    if quote:
        return quote

    finnhub_key = env.get("FINNHUB_API_KEY", "").strip()
    if finnhub_key and market_upper == "US":
        quote = fetch_finnhub_quote(ticker, finnhub_key)
        if quote:
            return quote

    eod_key = env.get("EOD_API_KEY", "").strip()
    if eod_key and market_upper in EOD_MARKET_SUFFIX:
        quote = fetch_eod_quote(ticker, market, eod_key)
        if quote:
            return quote

    yf_flag = env.get("ENABLE_YFINANCE", "").strip().lower()
    if yf_flag in ("1", "true", "yes", "on"):
        quote = fetch_yfinance_quote(ticker)
        if quote:
            return quote

    return None


def fetch_fallback_quotes(
    missing: list[dict[str, str]], env: dict[str, str], max_workers: int
) -> list[dict[str, Any]]:
    if not missing:
        return []
    recovered: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=min(max_workers, len(missing))) as executor:
        futures = {
            executor.submit(fetch_fallback_quote, item, env): item for item in missing
        }
        for future in as_completed(futures):
            item = futures[future]
            try:
                result = future.result()
            except Exception as exc:  # noqa: BLE001
                log(f"Warning: fallback chain crashed for {item['ticker']}: {exc}")
                continue
            if result:
                recovered.append(result)
    return recovered


def build_quote_record(
    raw_quote: dict[str, Any],
    watchlist_entry: dict[str, str],
) -> dict[str, Any]:
    ticker = watchlist_entry["ticker"]
    return {
        "ticker": ticker,
        "name": watchlist_entry["name"] or raw_quote.get("name", ""),
        "market": watchlist_entry["market"],
        "marketCapCategory": watchlist_entry["market_cap"],
        "category": watchlist_entry["category"],
        "tier": watchlist_entry.get("tier", ""),
        "hypothesis": watchlist_entry.get("hypothesis", ""),
        "notes": watchlist_entry.get("notes", ""),
        "price": parse_float(raw_quote.get("price")),
        "change": parse_float(raw_quote.get("change")),
        "changesPercentage": parse_float(raw_quote.get("changesPercentage")),
        "previousClose": parse_float(raw_quote.get("previousClose")),
        "open": parse_float(raw_quote.get("open")),
        "dayHigh": parse_float(raw_quote.get("dayHigh")),
        "dayLow": parse_float(raw_quote.get("dayLow")),
        "volume": parse_float(raw_quote.get("volume")),
        "tradeDate": raw_quote.get("tradeDate") or raw_quote.get("timestamp"),
        "source": raw_quote.get("source", "fmp"),
    }


def find_movers(
    quotes: list[dict[str, Any]], thresholds: dict[str, float]
) -> list[dict[str, Any]]:
    movers: list[dict[str, Any]] = []
    large_threshold = float(thresholds.get("large_cap_move", DEFAULT_THRESHOLDS["large_cap_move"]))
    small_threshold = float(thresholds.get("small_cap_move", DEFAULT_THRESHOLDS["small_cap_move"]))

    for quote in quotes:
        change_pct = parse_float(quote.get("changesPercentage"))
        if change_pct is None:
            continue
        threshold = (
            large_threshold
            if quote.get("marketCapCategory", "").strip().lower() == "large"
            else small_threshold
        )
        if abs(change_pct) >= threshold:
            movers.append({**quote, "threshold": threshold})
    return movers


def week_bounds(today: date) -> tuple[date, date]:
    monday = today - timedelta(days=today.weekday())
    friday = monday + timedelta(days=4)
    return monday, friday


def fetch_earnings_calendar(
    api_key: str, watchlist_map: dict[str, dict[str, str]],
    status: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    if status is not None:
        status.update(state="not_configured" if not api_key else "failed", source="fmp")
    if not api_key:
        log("Warning: FMP_API_KEY not set, skipping earnings calendar")
        return []

    monday, friday = week_bounds(date.today())
    url = (
        f"{FMP_BASE_URL}/earning_calendar"
        f"?from={monday.isoformat()}&to={friday.isoformat()}&apikey={api_key}"
    )

    try:
        payload = request_json(url)
    except Exception as exc:  # noqa: BLE001
        log(f"Warning: failed to fetch earnings calendar: {exc}")
        return []

    if not isinstance(payload, list):
        log(f"Warning: unexpected FMP earnings response: {payload}")
        return []

    results: list[dict[str, Any]] = []
    for item in payload:
        symbol = str(item.get("symbol", "")).strip().upper()
        if symbol not in watchlist_map:
            continue
        watch = watchlist_map[symbol]
        results.append(
            {
                "ticker": symbol,
                "name": watch["name"],
                "market": watch["market"],
                "category": watch["category"],
                "date": item.get("date"),
                "time": item.get("time"),
                "eps": parse_float(item.get("eps")),
                "epsEstimated": parse_float(item.get("epsEstimated")),
                "revenue": parse_float(item.get("revenue")),
                "revenueEstimated": parse_float(item.get("revenueEstimated")),
            }
        )

    results.sort(key=lambda row: (row.get("date") or "", row["ticker"]))
    if status is not None:
        status.update(state="ok", count=len(results), period_start=monday.isoformat(),
                      period_end=friday.isoformat())
    return results


def fetch_profile(ticker: str, api_key: str) -> list[dict[str, Any]]:
    url = f"{FMP_BASE_URL}/profile/{ticker}?apikey={api_key}"
    payload = request_json(url)
    if isinstance(payload, list):
        return payload
    log(f"Warning: unexpected FMP profile response for {ticker}: {payload}")
    return []


def classify_market_cap(mkt_cap: Any, country: str = "US") -> str:
    if not isinstance(mkt_cap, (int, float)) or mkt_cap <= 0:
        return ""
    # USD thresholds; CN/HK tickers report in CNY/HKD so scale by ~7.
    scale = 7 if country.upper() in ("CN", "HK") else 1
    large = 10_000_000_000 * scale
    mid = 2_000_000_000 * scale
    if mkt_cap > large:
        return "Large"
    if mkt_cap > mid:
        return "Mid"
    return "Small"


def normalize_profile(raw: dict[str, Any], requested_ticker: str) -> dict[str, Any]:
    country = raw.get("country", "") or ""
    mkt_cap = raw.get("mktCap", 0)
    return {
        "ticker": raw.get("symbol", requested_ticker),
        "name": raw.get("companyName", ""),
        "sector": raw.get("sector", "Unknown"),
        "industry": raw.get("industry", ""),
        "market_cap": mkt_cap,
        "cap_label": classify_market_cap(mkt_cap, country),
        "exchange": raw.get("exchangeShortName", ""),
        "country": country,
    }


def fetch_tushare_profile(client: Any, ticker: str) -> dict[str, Any] | None:
    """Fetch profile for A-share (.SH/.SZ) or HK (.HK) via Tushare.

    FMP coverage for Chinese onshore equities is incomplete (e.g. 601857.SH),
    and Tushare is the authoritative source even when FMP happens to return
    data for a given A-share ticker.
    """
    try:
        if ticker.endswith(CN_SUFFIXES):
            frame = client.stock_basic(
                ts_code=ticker,
                fields="ts_code,name,area,industry,market,fullname",
            )
            if frame is None or frame.empty:
                return None
            row = frame.iloc[0]
            name = str(row.get("name", "") or "")
            industry = str(row.get("industry", "") or "")
            exchange = "SHA" if ticker.endswith(".SH") else "SHZ"
            country = "CN"
        elif ticker.endswith(HK_SUFFIX):
            frame = client.hk_basic(ts_code=ticker, fields="ts_code,name,fullname")
            if frame is None or frame.empty:
                return None
            row = frame.iloc[0]
            name = str(row.get("name", "") or "")
            industry = ""
            exchange = "HKG"
            country = "HK"
        else:
            return None
    except Exception as exc:  # noqa: BLE001
        log(f"Warning: tushare profile request failed for {ticker}: {exc}")
        return None

    market_cap = 0.0
    if ticker.endswith(CN_SUFFIXES):
        try:
            end_date = date.today()
            start_date = end_date - timedelta(days=14)
            mv_frame = client.daily_basic(
                ts_code=ticker,
                start_date=start_date.strftime("%Y%m%d"),
                end_date=end_date.strftime("%Y%m%d"),
                fields="ts_code,trade_date,total_mv",
            )
            if mv_frame is not None and not mv_frame.empty:
                latest = mv_frame.sort_values("trade_date", ascending=False).iloc[0]
                total_mv_wan = parse_float(latest.get("total_mv"))
                if total_mv_wan is not None:
                    market_cap = total_mv_wan * 10_000  # 万元 → 元
        except Exception as exc:  # noqa: BLE001
            log(f"Warning: tushare daily_basic failed for {ticker}: {exc}")

    return {
        "ticker": ticker,
        "name": name,
        "sector": industry or ("Hong Kong" if country == "HK" else "A-Share"),
        "industry": industry,
        "market_cap": market_cap,
        "cap_label": classify_market_cap(market_cap, country),
        "exchange": exchange,
        "country": country,
    }


def fetch_profiles(
    tickers: list[str], api_key: str, tushare_token: str, max_workers: int
) -> list[dict[str, Any]]:
    if not tickers:
        return []

    tushare_tickers = [
        t for t in tickers if t.endswith(CN_SUFFIXES) or t.endswith(HK_SUFFIX)
    ]
    fmp_tickers = [t for t in tickers if t not in tushare_tickers]

    if fmp_tickers and not api_key:
        raise RuntimeError(
            "FMP_API_KEY is required for --profile mode (non-A-share / non-HK tickers)"
        )

    profiles: list[dict[str, Any]] = []

    if fmp_tickers:
        with ThreadPoolExecutor(max_workers=min(max_workers, len(fmp_tickers))) as executor:
            futures = {
                executor.submit(fetch_profile, ticker, api_key): ticker
                for ticker in fmp_tickers
            }
            for future in as_completed(futures):
                ticker = futures[future]
                try:
                    raw_list = future.result()
                    if raw_list:
                        profiles.append(normalize_profile(raw_list[0], ticker))
                    else:
                        profiles.append(
                            {
                                "ticker": ticker,
                                "name": "",
                                "sector": "Unrecognized",
                                "error": "Not found in FMP",
                            }
                        )
                except Exception as exc:  # noqa: BLE001
                    log(f"Warning: failed to fetch profile for {ticker}: {exc}")
                    profiles.append(
                        {
                            "ticker": ticker,
                            "name": "",
                            "sector": "Unrecognized",
                            "error": str(exc),
                        }
                    )

    if tushare_tickers:
        client = load_tushare_client(tushare_token) if tushare_token else None
        if client is None:
            for ticker in tushare_tickers:
                profiles.append(
                    {
                        "ticker": ticker,
                        "name": "",
                        "sector": "Unrecognized",
                        "error": "TUSHARE_TOKEN not set or tushare not installed",
                    }
                )
        else:
            with ThreadPoolExecutor(max_workers=min(max_workers, len(tushare_tickers))) as executor:
                futures = {
                    executor.submit(fetch_tushare_profile, client, ticker): ticker
                    for ticker in tushare_tickers
                }
                for future in as_completed(futures):
                    ticker = futures[future]
                    try:
                        profile = future.result()
                        if profile:
                            profiles.append(profile)
                        else:
                            profiles.append(
                                {
                                    "ticker": ticker,
                                    "name": "",
                                    "sector": "Unrecognized",
                                    "error": "Not found in Tushare",
                                }
                            )
                    except Exception as exc:  # noqa: BLE001
                        log(f"Warning: failed to fetch tushare profile for {ticker}: {exc}")
                        profiles.append(
                            {
                                "ticker": ticker,
                                "name": "",
                                "sector": "Unrecognized",
                                "error": str(exc),
                            }
                        )

    return sorted(profiles, key=lambda item: str(item.get("ticker", "")))


def parse_requested_tickers(value: str) -> list[str]:
    tickers = [token.strip().upper() for token in re.split(r"[\s,]+", value) if token.strip()]
    deduped: list[str] = []
    seen: set[str] = set()
    for ticker in tickers:
        if ticker not in seen:
            seen.add(ticker)
            deduped.append(ticker)
    return deduped


def build_snapshot(
    watchlist: list[dict[str, str]],
    api_key: str,
    tushare_token: str,
    env: dict[str, str],
    thresholds: dict[str, float],
    max_workers: int,
    include_earnings: bool,
) -> dict[str, Any]:
    watchlist_map = {item["ticker"]: item for item in watchlist}
    fmp_tickers = [
        item["ticker"]
        for item in watchlist
        if not item["ticker"].endswith(CN_SUFFIXES) and not item["ticker"].endswith(HK_SUFFIX)
    ]
    tushare_tickers = [
        item["ticker"]
        for item in watchlist
        if item["ticker"].endswith(CN_SUFFIXES) or item["ticker"].endswith(HK_SUFFIX)
    ]

    earnings_status: dict[str, Any] = {"state": "disabled"}
    quotes: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=3) as executor:
        quote_future = executor.submit(fetch_fmp_quotes, fmp_tickers, api_key, max_workers)
        tushare_future = executor.submit(
            fetch_tushare_quotes, tushare_tickers, tushare_token, max_workers
        )
        earnings_future = (
            executor.submit(fetch_earnings_calendar, api_key, watchlist_map, earnings_status)
            if include_earnings
            else None
        )

        fmp_quotes = quote_future.result()
        tushare_quotes = tushare_future.result()
        earnings = earnings_future.result() if earnings_future else []

    for raw in fmp_quotes:
        symbol = str(raw.get("symbol", "")).strip().upper()
        if symbol in watchlist_map:
            quotes.append(build_quote_record(raw, watchlist_map[symbol]))

    for raw in tushare_quotes:
        symbol = str(raw.get("symbol", "")).strip().upper()
        if symbol in watchlist_map:
            quotes.append(build_quote_record(raw, watchlist_map[symbol]))

    fetched_tickers = {quote["ticker"] for quote in quotes}
    missing_items = [item for item in watchlist if item["ticker"] not in fetched_tickers]
    if missing_items:
        log(
            f"Attempting fallback sources for {len(missing_items)} missing ticker(s): "
            f"{', '.join(item['ticker'] for item in missing_items)}"
        )
        fallback_raws = fetch_eastmoney_quotes(missing_items)
        got = {str(raw.get("symbol", "")).strip().upper() for raw in fallback_raws}
        fallback_raws += fetch_fallback_quotes(
            [item for item in missing_items if item["ticker"].upper() not in got], env, max_workers
        )
        for raw in fallback_raws:
            symbol = str(raw.get("symbol", "")).strip().upper()
            if symbol in watchlist_map:
                quotes.append(build_quote_record(raw, watchlist_map[symbol]))
        still_missing = [
            item["ticker"]
            for item in missing_items
            if item["ticker"] not in {q["ticker"] for q in quotes}
        ]
        if still_missing:
            log(
                f"Warning: no quote data returned (even after fallbacks) for: "
                f"{', '.join(still_missing)}"
            )

    quotes.sort(key=lambda row: row["ticker"])
    movers = sorted(find_movers(quotes, thresholds), key=lambda row: abs(row["changesPercentage"]), reverse=True)
    return {
        "quotes": quotes,
        "movers": movers,
        "earnings": earnings,
        "meta": {
            "fetched_at": datetime.now(timezone.utc).isoformat(),
            "quotes": {
                "state": "ok" if len(quotes) == len(watchlist) else "partial" if quotes else "unavailable",
                "requested": len(watchlist), "received": len(quotes),
                "missing_tickers": [x["ticker"] for x in watchlist
                                    if x["ticker"] not in {q["ticker"] for q in quotes}],
            },
            "earnings": earnings_status,
        },
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Fetch watchlist quotes, movers, and earnings")
    parser.add_argument(
        "--profile",
        metavar="TICKERS",
        help="Comma-separated tickers to fetch from FMP profile endpoint instead of quote mode",
    )
    parser.add_argument(
        "--max-workers",
        type=int,
        default=8,
        help="Maximum worker threads for parallel API calls",
    )
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()

    try:
        script_dir = Path(__file__).resolve().parent
        workspace_root = find_workspace_root(script_dir)
        config_dir = resolve_config_dir(workspace_root)
        config = load_config(resolve_config_path(config_dir))
        env = load_env(resolve_env_path(config_dir))
    except Exception as exc:  # noqa: BLE001
        log(f"Error: {exc}")
        return 1

    api_key = env["FMP_API_KEY"]
    tushare_token = env["TUSHARE_TOKEN"]
    config_thresholds = config.get("thresholds") or {}
    if not isinstance(config_thresholds, dict):
        log("Warning: config.thresholds is not a mapping, using defaults")
        config_thresholds = {}
    config_modules = config.get("modules") or {}
    if not isinstance(config_modules, dict):
        log("Warning: config.modules is not a mapping, using defaults")
        config_modules = {}
    thresholds = {
        **DEFAULT_THRESHOLDS,
        **config_thresholds,
    }

    try:
        if args.profile:
            tickers = parse_requested_tickers(args.profile)
            payload = {
                "profiles": fetch_profiles(
                    tickers, api_key, tushare_token, max(args.max_workers, 1)
                )
            }
        else:
            watchlist = parse_watchlist(resolve_watchlist_path(config_dir))
            payload = build_snapshot(
                watchlist=watchlist,
                api_key=api_key,
                tushare_token=tushare_token,
                env=env,
                thresholds=thresholds,
                max_workers=max(args.max_workers, 1),
                include_earnings=bool(config_modules.get("earnings", True)),
            )
    except Exception as exc:  # noqa: BLE001
        log(f"Error: {exc}")
        return 1

    json.dump(payload, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
