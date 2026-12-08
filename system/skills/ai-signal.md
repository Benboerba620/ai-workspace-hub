# AI Signal（AI 一线日报）

> 读 AI Signal 中央 JSON，写一份中文日报：AI 一线人物的播客、X 推文、Anthropic / OpenAI / Google DeepMind 官方博客。不用填内容类 API key。
> 接线和写入位置见 `system/integrations/ai-signal.md`。

## 触发词

"AI 日报" / "ai-signal" / "AI 一线" / "今天 AI 圈说了什么" / "精读 P2"

## 前置条件

1. `tools/ai-signal/scripts/prepare_digest.py` 存在；不存在时按接线说明「没装时」补装，先告诉用户要下载。
2. 依赖：`python3 -m pip install -r tools/ai-signal/requirements.txt`（只有 `httpx[socks]`）。如果工作区有 `.venv`，用 `.venv` 里的 Python。

## 流程

1. 运行：
   ```bash
   python3 tools/ai-signal/scripts/prepare_digest.py --out workspace/cache/ai-signal
   ```
   标准输出是一份小清单，里面的 `payload_file` 指向完整数据。
2. 读 `payload_file`，按 `tools/ai-signal/references/content-delivery-digest-run.md` 和 `tools/ai-signal/prompts/` 写日报。保留清单里的 `warnings` 和各来源的健康状态；「没有新内容」和「没抓到」分开写。
3. 写入 `output/ai-signal/YYYY-MM/YYYY-MM-DD.md`，顶部：
   ```yaml
   ---
   type: ai-signal
   title: AI 一线日报 YYYY-MM-DD
   date: YYYY-MM-DD
   ---
   ```
4. 正文开头列出和 `config/daily-watchlist-watchlist.md` 里公司有关的条目（只标出来，不建证据）。
5. 日报发给用户后，按清单里的 `delivery_mark_file` 标记已读，明天不重复。

## 精读

用户说「精读 P2 / B1」时，按 ai-signal 的 `references/manual-trigger.md` 取这一条全文；整理结果按 `system/skills/podcast.md` 写进 `wiki/sources/`。

## 每天自动跑

Agent 支持定时任务时，可以设成每天早上跑一次本流程。用户的偏好（语言、详略）存在 `~/.ai-signal/config.json`，由 ai-signal 自己管理。
