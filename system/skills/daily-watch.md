# Daily Watch（日报监控）

> 获取股票行情、检测异动、搜索新闻、生成每日结构化报告，把新信号登记为独立证据并链接到假设。
> 代码位于 `tools/daily-watch/`，原始项目 [daily-watchlist](https://github.com/Benboerba620/daily-watchlist)。

## 触发词

"今日日报" / "daily watchlist" / "盯盘日报" / "dw-today" / "生成日报"

## 前置条件

1. 安装依赖：`python3 -m pip install -r tools/daily-watch/requirements.txt`
   - 使用 tushare 时另装：`python3 -m pip install -r tools/daily-watch/requirements-tushare.txt`
   - 需要 Python 3.10+。先运行 `python3 --version`；如果低于 3.10，改用 `python3.10` / `python3.11` / `python3.12`，或引导用户安装新版 Python
   - 如果环境只有 `python` 且版本 ≥3.10，把命令里的 `python3` 替换成 `python`
2. 配置文件（首次使用时从 `tools/daily-watch/config-examples/` 复制到 `config/`）：
   - `daily-watchlist.yaml` — 主配置
   - `daily-watchlist.env` — API key
   - `daily-watchlist-watchlist.md` — 股票池
   - `hypothesis-tracker.yaml` — 假设追踪配置
   - `hypothesis-tracker.rules.md` — 投资纪律
3. 如需 API 数据，在 `config/daily-watchlist.env` 填入对应数据源 key；没有 Key 也可以生成骨架并尝试无 Key 降级源

Agent 首次使用时检查上述条件，缺什么补什么。
免费与低成本数据源的选择、安装命令和授权边界统一读取 `DATA-SOURCES.md`，不要凭旧印象承诺额度。

## 核心流程（dw-today）

1. 读取 `config/daily-watchlist.yaml` + `config/daily-watchlist-watchlist.md`
2. 运行数据脚本：
   ```bash
   python3 tools/daily-watch/scripts/generate_daily_report.py
   ```
3. 脚本输出报告骨架到 `output/daily-watch/YYYY-MM/YYYY-MM-DD.md`，同时把行情存成 `output/daily-watch/market-data.json`（看板「市场」页读它，每次覆盖成最新）
4. Agent 用 websearch 补充新闻：异动原因、财报反应、行业动态
5. Agent 扫描 `hypothesis/H*.md`。可确认的行情/财报信号先写入 `evidence/YYYY-MM/`，再把证据 ID 引用到相关假设；主题匹配仍只提示，不自动造证据
6. 最终报告写入，更新 `workspace/meta/active-context.md`

日报默认只处理上一份日报之后的新证据，使用 `dedup_key` 避免重复堆积；这仍是现有 `daily-watch`，不是新的日报类型。日报不自动改变假设确定性或状态。命中证伪条件、关键催化剂、财报或连续多条同方向证据时，追加待确认复盘项，并提示按 `system/skills/hypothesis-review.md` 启动复盘。

## 数据源优先级

| 优先级 | 数据源 | 市场 | env key | 费用 | 获取 |
|--------|--------|------|---------|------|------|
| 1 | tushare | A 股 (.SH/.SZ)、港股 | `TUSHARE_TOKEN` | 120 积分非复权日线当前 0 元；其他看权限 | [注册](https://tushare.pro/register) |
| 2 | FMP | 免费 Basic 以美股 EOD/profile 测试为主；扩展市场看套餐 | `FMP_API_KEY` | 免费 250 次/日 / 付费 | [Pricing](https://site.financialmodelingprep.com/developer/docs/pricing) |
| 3+ | Nasdaq（美股）/ 东方财富（A 股、港股）/ Finnhub / EODHD / yfinance | 各自覆盖 | Nasdaq、东方财富无 Key；其余各自 key | 自动 fallback | `DATA-SOURCES.md` |

无任何 key → 美股走 Nasdaq，A 股、港股走东方财富，其余缺口在报告骨架中标 `[待补充]`，agent 用 websearch 补充。

Longbridge Skill/CLI 是独立 Agent 扩展，不是 `tools/daily-watch/` 的内置数据源。需要时可用于 Agent 的临时查询，但不要把它写成日报脚本已接入。

## 输出路径

| 输出 | 路径 |
|------|------|
| 日报 | `output/daily-watch/YYYY-MM/YYYY-MM-DD.md` |
| 独立证据 | `evidence/YYYY-MM/E-*.md` |
| 假设证据 | `hypothesis/H*.md`（只追加证据引用） |
| 长期结论 | `wiki/explorations/`（可选沉淀） |

## 股票池格式

`config/daily-watchlist-watchlist.md` 是 markdown 表格：

```markdown
| Ticker | Name | Market | Market Cap | Category | Tier | Hypothesis | Notes |
|--------|------|--------|------------|----------|------|------------|-------|
| NVDA | NVIDIA | US | Mega | Semiconductor | HOT | H1 | AI GPU leader |
```

必需列：Ticker, Name, Market, Market Cap, Category
可选列：Tier, Hypothesis, Notes

## 异动阈值（可在 yaml 配置）

- 大盘股：±3%
- 小盘股：±7%

## 降级策略

| 缺少 | 行为 |
|------|------|
| 所有数据源 key | 生成骨架报告，行情数据标 `[待补充]` |
| websearch | 只输出数据表格，跳过新闻分析 |
| 假设文件 | 跳过假设关联段 |

## 冒烟测试

```bash
python3 tools/daily-watch/scripts/check_setup.py --init
```
