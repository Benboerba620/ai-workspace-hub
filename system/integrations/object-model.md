# 研究对象与状态契约

> Markdown 是用户界面，frontmatter 是机器可读的当前状态。正文保存分析和历史，不重复维护另一份“当前状态”。

## 稳定 ID

| 对象 | ID 示例 | 唯一真相 |
|---|---|---|
| 研究 | `R20260711-01` | `output/research/*.md` frontmatter |
| 假设 | `H1` | `hypothesis/H*.md` frontmatter |
| 证据 | `E-20260711-mover-ifx-de-H1` | `evidence/YYYY-MM/*.md` frontmatter |
| 待确认动作 | `Q-20260711-01` | `workspace/review-queue.md` 表格 |
| Exploration | `EXP-20260720-01` | `wiki/explorations/*.md` frontmatter |
| Pattern | `PAT-20260720-01` | `wiki/patterns/*.md` frontmatter |
| Rule | `RULE-20260720-01` | `wiki/rules/*.md` frontmatter |
| 公司 / 标的 | `IFX.DE` | 市场 ticker；无 ticker 时用稳定 entity slug |

ID 创建后不因标题、文件名或观点变化而改变。旧文件没有 `id` 时仍可读取，并在下次人工更新时补齐，不做批量重写。

## 状态唯一来源

- 假设的当前 `status`、`certainty`、`updated_at`、`last_reviewed_at` 只认 frontmatter。
- 研究的当前 `status` 只认 frontmatter；建议值为 `draft / active / closed / archived`。
- 研究开始前的本地扫描只认对应 `output/research/preflight/{R-ID}.md` 回执；研究 frontmatter 用 `preflight_id / knowledge_used / wiki_pages_loaded` 引用，不把“我记得查过”当记录。
- 证据的当前审核状态只认 `review_status`；建议值为 `pending / confirmed / rejected`。
- Exploration、Pattern、Rule 的当前 `status`、`review_due`、适用范围和失效信号只认各自知识卡 frontmatter；短索引是自动生成的路由，不是状态真相。
- 规则调用事实只追加到 `workspace/knowledge-usage.jsonl`，调用次数不能覆盖证据和生命周期状态。
- `config/daily-watchlist-watchlist.md` 是驱动日报的唯一股票池。`workspace/monitoring/` 只做用户看板和专题视图。
- 正文日志记录“曾经发生过什么”，不能反向覆盖 frontmatter 的当前状态。

## 关联字段

研究、假设、证据之间，以及它们和公司之间，只靠文件顶部的关联字段连起来。正文里提到某家公司不算关联。

| 字段 | 写在哪 | 写什么 |
|---|---|---|
| `linked_entities` | 研究、假设、证据 | 股票代码列表，例如 `[600104.SH, 0700.HK]` |
| `linked_hypotheses` | 研究、证据 | 假设编号，例如 `[H1]` |
| `linked_research` | 假设 | 研究编号，例如 `[R20261201-01]` |
| `hypothesis_id` | `portfolio/holdings.csv` 的一列 | 这笔持仓依据的假设编号，多条用分号隔开 |

- 列表可以写成一行 `[a, b]`，也可以分行写 `- a`。
- 股票代码不要求统一写法：`600104.SH` 和 `600104.SS` 算同一只，`0700.HK`、`00700.HK`、`700.HK` 也算同一只。旧文件用 `ticker` / `tickers` / `symbol` / `symbols` 字段的，照样认。
- 最终判断挂在假设上：确定性只写在假设顶部的 `certainty`。公司通过 `linked_entities` 挂到假设下面，不另建公司级的状态文件。

## 公司视图和信号（现场算，不存）

- **公司视图**：网页看板点开一只股票时，现场拼出这家公司的情况：持仓和依据的假设、价值回归排名、挂了这家公司的假设（带确定性）、研究、证据。这些都从上面的字段读出来，没有单独的文件。
- **确定性变化**：看板显示「上一次 → 现在」，取自假设正文「确定性变化日志」表格的最后两行。下调会标出来。日志是历史，当前值仍只认顶部的 `certainty`。
- **信号**：价值回归的结果只读显示，不写进工作区。信号页的「研究这只」只复制一段研究指令给 AI，研究文件按 `system/skills/research.md` 新建，并在 `linked_entities` 写上这只股票。
- **价值回归自带的「跟踪」**：价值回归装在 Hub 里时（Step 6.5，或用 `HUB_AVR_DIR` 指过去），假设只写在 Hub 的 `hypothesis/`，不写价值回归的 `tracking/`。价值回归单独使用时，照旧用它自己的跟踪。

## 证据最小字段

```yaml
---
id: E-20260711-mover-ifx-de-H1
type: evidence
observed_at: 2026-07-11
recorded_at: 2026-07-11
source_type: daily-watch
source_path: output/daily-watch/2026-07/2026-07-11.md
source_url:
direction: pending
confidence: pending
review_status: pending
linked_hypotheses: [H1]
linked_entities: [IFX.DE]
metric: price_change
dedup_key: DW-2026-07-11-mover-ifx-de-H1
---
```

证据正文写清“观察到什么”和“为什么可能相关”。`direction` 只有复盘后才改成 `strengthen / weaken / neutral`；行情涨跌本身默认保持 `pending`。

## 待确认队列

以下动作必须先进入 `workspace/review-queue.md`：

- 把研究结论沉淀进 wiki；
- 新建假设或改变假设确定性、状态；
- 把标的加入执行股票池；
- 把研究偏好观察固化成稳定偏好。

用户确认后先执行动作，再把队列状态改成 `done`；拒绝则改成 `rejected`，保留决策记录。
队列新增、去重和状态更新由 `system/scripts/review_queue.py` 执行。

知识卡的状态迁移、晋级门槛、索引重建和选择性加载由 `system/scripts/knowledge_lifecycle.py` 执行；迁移命令默认只预览，只有同时提供 `--apply --confirmed` 才会写入。

<!-- 文件说明：跨研究、假设、证据和待确认动作的统一对象协议。 -->
