# INSTALL-FOR-AI

把下面这句话发给 Codex、Claude Code、Cursor、Cline 或任何能读写文件的 AI agent：

> 帮我按这个协议安装 AI Workspace Hub：https://raw.githubusercontent.com/Benboerba620/ai-workspace-hub/main/INSTALL-FOR-AI.md
> 如果抓不到协议全文，先 `git clone https://github.com/Benboerba620/ai-workspace-hub.git`，再读源码里的 `INSTALL-FOR-AI.md` 逐字执行。

用户想自己装、不经过 AI 的，用一键安装脚本（README「方式一」）：`install.sh` / `install.ps1` 会建工作区、装入门配置（`--starter`）、在工作区里建 `.venv` 装依赖、装 AI Signal 和策略可视化、构建看板。用户已经用脚本装过的，不要再按本协议装一遍。

（给 agent 的提醒：网页抓取常返回摘要。执行安装前确认你拿到的是协议**全文**——全文包含「安装步骤 Step 0-8」；只拿到摘要就走 git clone 通路。）

---

## Agent 安装目标

你要帮用户创建一个 all-in-one AI 研究工作系统，包含六大能力。

安装分两档：Core Mode 是零 API 的 Markdown 工作流，安装后应立刻可用；Enhanced Mode 是播客摘要、行情数据、日报监控等自动化能力。如果用户只是试跑，可以先不填 key；如果用户明确想启用自动化，安装后应建议他填写自己的 API key。

注意：如果用户只是想试跑本 repo，不需要安装。直接在 Codex 里打开本目录，然后执行 `SMOKE-TEST.md` 里的任务即可。

完成后，用户应该得到：

```text
my-ai-workspace/
├── AGENTS.md
├── CLAUDE.md
├── workspace/workspace-config.md
├── workspace/meta/active-context.md
├── workspace/meta/friction-log.md
├── workspace/review-queue.md
├── workspace/monitoring/ / archive/
├── wiki/_schema.md
├── wiki/raw/ / sources/ / entities/ / concepts/ / explorations/
├── inbox/
├── output/ / output/screen/ / output/daily-watch/
├── hypothesis/
├── evidence/
├── portfolio/journal/
├── config/
├── tools/podcast/（含 scripts/ examples/ .env.example requirements.txt）
├── tools/daily-watch/（含 scripts/ config-examples/ templates/ requirements.txt）
├── tools/value-reversion/（可选，Step 6.5 装；独立仓库 visual-stock）
├── tools/ai-signal/（可选，Step 6 装；独立仓库 ai-signal）
├── system/interfaces/ / integrations/ / skills/ / scripts/ / templates/
└── requirements.txt / requirements-pdf.txt
```

完成安装不等于必须配完 API key。只要 Core Mode 可用，用户就可以先开始使用；但如果目标是播客摘要、行情日报、自动监控，API key 是推荐配置项。

---

## 安装前只问 4 个问题

一次只问一个问题。

1. 工作区要放在哪里？默认：当前目录。
2. 主要用途是什么？默认：股票研究；也可以选择写作、播客整理或个人知识库。
3. 是否已经有 wiki？如果有，路径是什么？
4. 你用 Obsidian 当阅读器吗？默认：不用。用 → 安装阅读台（Obsidian Bases 仪表盘，自动汇总 inbox / 研究 / 筛选 / 播客 / 日报的新内容）。

如果用户不确定，就用默认值继续，不要卡住。

---

## 安装步骤

### Step 0：取得安装源

安装需要联网读取本仓库。先判断当前目录是否已经是 AI Workspace Hub 源码：

- 若当前目录存在本文件和 `system/scripts/install_workspace.py`，将当前目录记为 `{SOURCE_ROOT}`。
- 否则，把仓库临时克隆到系统临时目录，再将该目录记为 `{SOURCE_ROOT}`：

```bash
git clone --depth 1 https://github.com/Benboerba620/ai-workspace-hub.git "{临时目录}/ai-workspace-hub-source"
```

临时目录按平台取：Windows 用 `%TEMP%`，macOS / Linux 用 `/tmp`（或 `mktemp -d`）。

如果环境没有 Git，下载 GitHub 源码 ZIP 并解压到临时目录。不要把临时源码目录当成用户工作区。

### 推荐：运行安全安装器

安装器只使用 Python 标准库，不安装依赖。目标目录为空时直接安装；目标目录非空时默认停止，只有用户确认合并后才加 `--merge`，并且所有已有文件都原样保留。

命令默认使用 `python3`，且需要 Python 3.10+。先运行 `python3 --version`；如果版本低于 3.10，改用 `python3.10` / `python3.11` / `python3.12`，或引导用户安装新版 Python。如果用户环境只有 `python` 且版本 ≥3.10，把 `python3` 替换成 `python`；不要因为命令名不同就判定安装失败。

```bash
python3 "{SOURCE_ROOT}/system/scripts/install_workspace.py" \
  --source "{SOURCE_ROOT}" \
  --target "{用户工作区}" \
  --name "{项目名}" \
  --primary-use "{主要用途}" \
  --wiki-root "{wiki路径}"
```

用户想要现成的例子参考时（主要用途是股票研究的默认要），加 `--starter`：股票池换成 A/港/美 17 只的入门版，并装入宁德时代完整例子（研究 R20261208-90、假设 H0、四条证据、wiki 公司档案）、一份 AI 一线日报示例、一个播客进 wiki 的示例（原文、摘要、概念页）。文件顶部都有 `example: true`。

参数说明：用户没有现成 wiki 时，`--wiki-root` 直接省略（默认值 `./wiki`，即在工作区内新建）；只有用户给出**已存在**的 wiki 路径时才传该参数。用户用 Obsidian 时加 `--obsidian-reading-hub`；目标目录里已有 `.obsidian/`（装进现有 Obsidian 库）时安装器会自动启用，不用手动传参。

安装器成功后跳到 Step 3 继续。没有 Python 时，Agent 按下面的 Step 1-2 使用文件工具完成同样操作。

### Step 1：手动创建目录（安装器不可用时）

```text
workspace/meta/
workspace/monitoring/
workspace/archive/
wiki/raw/
wiki/sources/
wiki/entities/
wiki/concepts/
wiki/explorations/
inbox/
output/
output/research/
output/screen/
output/pod2wiki/
output/daily-watch/
output/ai-signal/
hypothesis/
evidence/
portfolio/journal/
config/
tools/podcast/scripts/
tools/podcast/examples/
tools/daily-watch/scripts/
tools/daily-watch/config-examples/
tools/daily-watch/templates/
system/interfaces/
system/integrations/
system/skills/
system/scripts/
system/templates/
```

### Step 2：手动写入核心文件（安装器不可用时）

复制模板和工具代码：

**入口文件**（从 `system/templates/` 复制）：
- `DATA-SOURCES.md` -> `DATA-SOURCES.md`
- `system/templates/AGENTS.md` -> `AGENTS.md`
- `system/templates/CLAUDE.md` -> `CLAUDE.md`
- `system/templates/workspace-config.md` -> `workspace/workspace-config.md`
- `system/templates/active-context.md` -> `workspace/meta/active-context.md`
- `system/templates/friction-log.md` -> `workspace/meta/friction-log.md`
- `system/templates/research-profile.md` -> `workspace/research-profile.md`
- `system/templates/review-queue.md` -> `workspace/review-queue.md`
- `system/templates/interfaces-README.md` -> `system/interfaces/README.md`

**可选：Obsidian 阅读台**（仅当用户使用 Obsidian）：
- `system/templates/reading-hub.base` -> `reading-hub.base`
- `system/templates/reading-hub.md` -> `reading-hub.md`

**知识库**：
- `wiki/_schema.md` -> `wiki/_schema.md`
- `evidence/README.md` -> `evidence/README.md`

**Skills**（能力说明书）：
- `system/skills/first-ingest.md` -> `system/skills/first-ingest.md`
- `system/skills/first-research.md` -> `system/skills/first-research.md`
- `system/skills/research.md` -> `system/skills/research.md`
- `system/skills/research-closeout.md` -> `system/skills/research-closeout.md`
- `system/skills/hypothesis-review.md` -> `system/skills/hypothesis-review.md`
- `system/skills/workspace-status.md` -> `system/skills/workspace-status.md`
- `system/skills/upgrade-workspace.md` -> `system/skills/upgrade-workspace.md`
- `system/skills/screen.md` -> `system/skills/screen.md`
- `system/skills/podcast.md` -> `system/skills/podcast.md`
- `system/skills/ai-signal.md` -> `system/skills/ai-signal.md`
- `system/skills/daily-watch.md` -> `system/skills/daily-watch.md`
- `system/skills/daily-watch-import.md` -> `system/skills/daily-watch-import.md`
- `system/skills/daily-watch-ht.md` -> `system/skills/daily-watch-ht.md`
- `system/skills/pdf-ingest.md` -> `system/skills/pdf-ingest.md`
- `system/skills/post-install-cleanup.md` -> `system/skills/post-install-cleanup.md`
- `system/skills/structure-health.md` -> `system/skills/structure-health.md`
- `system/skills/_template.md` -> `system/skills/_template.md`

**Integrations**（内部接线说明）：
- `system/integrations/personal-wiki.md` -> `system/integrations/personal-wiki.md`
- `system/integrations/hypothesis-tracker.md` -> `system/integrations/hypothesis-tracker.md`
- `system/integrations/pod2wiki.md` -> `system/integrations/pod2wiki.md`
- `system/integrations/ai-signal.md` -> `system/integrations/ai-signal.md`
- `system/integrations/daily-watchlist.md` -> `system/integrations/daily-watchlist.md`
- `system/integrations/object-model.md` -> `system/integrations/object-model.md`
- `system/integrations/_template.md` -> `system/integrations/_template.md`

**工具代码**：
- `tools/podcast/` 整个目录（scripts/ examples/ .env.example requirements.txt pyproject.toml）
- `tools/daily-watch/` 整个目录（scripts/ config-examples/ templates/ requirements.txt pyproject.toml）
- `system/scripts/pdf_to_md.py` -> `system/scripts/pdf_to_md.py`
- `system/scripts/install_workspace.py` -> `system/scripts/install_workspace.py`
- `system/scripts/check_workspace.py` -> `system/scripts/check_workspace.py`
- `system/scripts/workspace_status.py` -> `system/scripts/workspace_status.py`
- `system/scripts/review_queue.py` -> `system/scripts/review_queue.py`
- `system/scripts/upgrade_workspace.py` -> `system/scripts/upgrade_workspace.py`

**依赖文件**：
- `requirements.txt` -> `requirements.txt`
- `requirements.lock` -> `requirements.lock`
- `requirements-pdf.txt` -> `requirements-pdf.txt`

**试跑材料**：
- `inbox/first-note.md` -> `inbox/first-note.md`
- `inbox/sample-ai-workspace.pdf` -> `inbox/sample-ai-workspace.pdf`

按用户用途替换模板里的占位符。

说明：

- Codex 优先读取 `AGENTS.md`。
- Claude Code 优先读取 `CLAUDE.md`。
- 两个文件应该表达同一套规则，不要分叉成两套系统。

### Step 3：写入接口说明

在 `system/interfaces/README.md` 中记录：

```markdown
# Interfaces

## personal wiki
- status: enabled
- wiki_root: ./wiki
- schema: karpathy-claude-wiki compatible

## podcast
- status: enabled
- project_path: ./tools/podcast
- writes_to: wiki/sources, wiki/raw/podcasts, output/pod2wiki

## daily-watch
- status: enabled
- project_path: ./tools/daily-watch
- reads_from: config/daily-watchlist-watchlist.md, wiki/entities, wiki/concepts
- writes_to: output/daily-watch, evidence, hypothesis（证据引用）

## screen
- status: enabled
- writes_to: output/screen
```

### Step 4：接入 personal wiki

如果用户已有 wiki，不要复制旧 wiki，只记录路径：

```markdown
- personal_wiki_status: `enabled`
- wiki_root: `用户给出的路径`
```

如果没有现成 wiki，保留新建的最小 `wiki/` 目录。

### Step 5：运行 Core Mode 检查

安装后先检查零 API 的核心工作流，不要先要求用户填写 API key：

```bash
python3 "{用户工作区}/system/scripts/check_workspace.py" --root "{用户工作区}"
```

判断方式：

- `Core Mode result: READY`：安装成功，用户可以开始用 `inbox → wiki → output` 工作流。
- Enhanced Mode 里的 API key 警告：只代表可选自动化未开启，不是安装失败。
- 如果 Python 不可用，但核心文件都已经复制完成，也可以让用户直接用 AI agent 执行 `inbox/first-note.md → wiki` 的 Markdown 试跑。

### Step 6：按用户市场引导免费数据源与 LLM（Enhanced Mode）

先明确告诉用户：`daily-watch` 和 `podcast` 已经随 Hub 就位，不需要安装独立项目。再只问一个合并问题：主要跟踪美股、A 股、港股/其他市场中的哪些，以及现在是否要开启行情日报、wiki 自动标签或播客摘要。不要把 key 当成安装成功的硬前置；用户暂时不填时，明确说明 Core Mode 仍可运行。

问用户追踪哪些市场，然后设置对应配置：

1. 复制工具配置示例到 `config/`：
   - `tools/daily-watch/config-examples/daily-watchlist.example.yaml` -> `config/daily-watchlist.yaml`
   - `tools/daily-watch/config-examples/daily-watchlist.env.example` -> `config/daily-watchlist.env`
   - `tools/daily-watch/config-examples/daily-watchlist.watchlist.example.md` -> `config/daily-watchlist-watchlist.md`
   - `tools/daily-watch/config-examples/hypothesis-tracker.example.yaml` -> `config/hypothesis-tracker.yaml`
   - `tools/daily-watch/config-examples/hypothesis-tracker.rules.example.md` -> `config/hypothesis-tracker.rules.md`
   - `tools/podcast/examples/config.ai-investing.yaml` -> `config/pod2wiki.config.yaml`
   - `tools/podcast/.env.example` -> `config/pod2wiki.env`

2. 按市场推荐最低成本路径，不要笼统地把 FMP 写成“免费全球行情”：

| 用户需求 | 首选 | 需要配置 | 没配置时 |
|------|------|---------|---------|
| 美股基础行情 | Nasdaq 无 Key 降级源 | 只需安装 `requirements.txt` | 自动尝试 Nasdaq |
| 美股备用行情 | Finnhub 免费账户 | `FINNHUB_API_KEY` | 继续用 Nasdaq |
| A 股、港股最新价 | 东方财富无 Key 降级源 | 只需安装 `requirements.txt` | 自动尝试东方财富 |
| A 股日线 | Tushare 当前 120 积分档可起步 | `TUSHARE_TOKEN` + `requirements-tushare.txt` | 走东方财富 |
| 多市场个人研究备用 | yfinance | 安装 `yfinance` + `ENABLE_YFINANCE=1` | 不启用该降级源 |
| 港股/KR/FI 小股票池最近 EOD 备用 | EODHD 免费账户当前 20 次/日；不是实时价 | `EOD_API_KEY` | 跳过该降级源 |
| EOD/profile 测试 | FMP 免费 Basic 当前 250 次/日 | `FMP_API_KEY` | 美股仍可尝试 Nasdaq |
| wiki 自动标签 + 播客摘要 | 兼容的 LLM API | `LLM_API_KEY` + provider/model/base URL | wiki 保留空标签；播客用 `--no-llm` |

3. 打开工作区根目录的 `DATA-SOURCES.md`，把对应市场的官方链接、安装命令、额度边界和验证命令展示给用户。免费政策是易变事实；如果当前日期明显晚于文档的“最近核对”日期，先查服务商官方页面再承诺额度。

4. key 只写入本地 `config/*.env`，不在终端回显、不写进 README/AGENTS/聊天总结。配置后运行：

```bash
python3 "{用户工作区}/system/scripts/check_workspace.py" --root "{用户工作区}"
python3 "{用户工作区}/tools/daily-watch/scripts/check_setup.py"
```

AI 一线日报（AI Signal）不用 key：问用户要不要，要就按 `system/integrations/ai-signal.md`「没装时」把 ai-signal 克隆到 `{用户工作区}/tools/ai-signal/`，以后用户说「生成今天的 AI 一线日报」按 `system/skills/ai-signal.md` 执行。

Longbridge 不是上述脚本的环境变量数据源。它是独立 Agent Skill/CLI/MCP；用户需要时，按[官方安装说明](https://open.longbridge.com/zh-CN/skill/)另行安装和授权，可用于 screen / research 的行情查询。

### Step 6.5：可选——网页看板和价值回归信号

问用户一个问题：要不要装网页看板？看板在浏览器里看持仓行情、读材料，「信号」页显示 A 股和港股里估值处于自己 10 年低位、现金流过关的公司。默认：主要用途是股票研究、且跟踪 A 股或港股的，推荐装；其他用途跳过。

**1. 价值回归（Python，给「信号」页供数据）**

价值回归是独立项目 [策略可视化（visual-stock）](https://github.com/Benboerba620/visual-stock)，代码不复制进 Hub，装在工作区的 `tools/value-reversion/`（已在 `.gitignore` 里，它自己是一个 git 仓库，以后在里面 `git pull` 升级）：

```bash
git clone https://github.com/Benboerba620/visual-stock.git "{用户工作区}/tools/value-reversion"
cd "{用户工作区}/tools/value-reversion"
bash install.sh --no-serve          # Windows：set AVR_NO_SERVE=1 后运行 install.bat
```

装好自带一份 350 只股票的真实数据快照（不是实时数据），不用等下载。之后告诉用户：在 `tools/value-reversion/` 里运行 `./avr.sh run` 更新到最新数据（约 5 分钟），或 `./avr.sh daily --schedule` 设成每个工作日 18:30 自动更新。它自己的看板是 `./avr.sh`（http://127.0.0.1:8765），「信号」页每行的「看详情」会跳到那里。

已经单独装过价值回归的用户，不用再装一份：启动看板时设环境变量 `HUB_AVR_DIR` 指向已有的安装目录。

**2. 网页看板（需要 Node.js 22.18+）**

```bash
cd "{Hub 安装源}/hub-ui"
npm ci
npm run build
HUB_WORKSPACE_ROOT="{用户工作区}" npm start      # Windows PowerShell：$env:HUB_WORKSPACE_ROOT="{用户工作区}"; npm start
```

打开 http://127.0.0.1:3000/ 。没设 `HUB_WORKSPACE_ROOT` 时显示虚构的演示数据，页面顶部有「演示模式」提示。看板只读：不下单、不运行 AI、不改工作区文件。

没有 Node.js 的用户先跳过这一步；价值回归自己的看板只要 Python，照样能用。

### Step 7：完成后告诉用户

给用户这些可见结果：

1. `AGENTS.md` 和 `CLAUDE.md` 已创建。
2. `tools/podcast/` 和 `tools/daily-watch/` 已就位。
3. `check_workspace.py` 已显示 Core Mode 是否可用；如果用户还没填 API key，说明 Enhanced Mode 可之后再开。
4. `DATA-SOURCES.md` 已就位；说明零 Key、免费档和付费档的区别，并给出用户所选市场的下一步。
5. 如果装了网页看板：地址 http://127.0.0.1:3000/ ，「信号」页显示价值回归结果；价值回归的数据快照日期写在信号页顶部，需要用户自己运行 `./avr.sh run` 或设定时更新。
6. 如果用户用 Obsidian：`reading-hub.md` 已安装为阅读首页（需要 Obsidian 1.9+ 的 Bases 功能），每天从它开始扫新内容。

先用一份材料确认系统能工作：

> 把一篇文章或一段笔记放进 `inbox/`，让 AI agent 帮你转成 `wiki/sources/` 页面。

样例通过后，打开 `START-HERE.md`，开始第一份真实股票研究：

> 研究一家公司，同时帮我建立第一版研究偏好。公司是：____；我现在关注它是因为：____。

首次研究形成研究偏好 v0.1，并把值得持续验证的判断分流为假设后，才算完成用户激活。

### Step 8：上手后提议瘦身

等用户跑通几次、不再需要上手引导，主动提议一次性瘦身：

> 你已经熟悉了，要不要我把安装时的脚手架清掉、精简每次必读的文件？说一句"精简系统"即可。

这会执行 `system/skills/post-install-cleanup.md`。

---

## 安装原则

- 不要把 API key 当成安装前提；先让 Core Mode 跑通。
- 如果用户想启用自动化功能，要主动建议他配置自己的 API key。
- 不要因为 Enhanced Mode 缺 key 就告诉用户“安装失败”。
- 按本协议代装时，不要默认安装 Python 依赖（首次使用对应工具时再装）。一键安装脚本是用户自己选的另一条路，会在工作区 `.venv` 里装好依赖。
- 不要声称安装过程不联网；取得源码需要联网，安装完成后的 Markdown 基座才可以离线运行。
- 不要默认创建 Git commit。
- 不要默认 push 到 GitHub。
- 不要把用户的旧资料复制进新项目。
- 不要把一次性偏好写进 `AGENTS.md` 或 `CLAUDE.md`。
- 遇到摩擦时，优先记录到 `workspace/meta/friction-log.md`。

<!-- 文件说明：交给 AI agent 执行的安装协议。 -->

### 交互整理与后台自动摘要

不要因为用户未配置 LLM Key 阻止当前会话整理材料。播客交互整理使用 `system/skills/podcast.md` 的 `--agent-handoff` 流程，由当前 Agent 完成；只有后台脚本独立摘要需要配置 LLM Key。
