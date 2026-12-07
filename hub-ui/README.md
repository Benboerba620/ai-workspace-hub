# AI Workspace Hub UI

本地只读看板，用于**看盘与阅读输出材料**。研究、抓取和材料生成继续在原有 Agent 工作流中完成。

## 启动

需要 Node.js 22.18+（推荐 Node 24），在仓库根目录运行：

```bash
cd hub-ui
npm ci
npm run build
npm start
```

打开 <http://127.0.0.1:3000/>。默认使用随仓库分发的 `sample-workspace/`，行情、持仓和材料均为虚构示例，顶部明确标注“演示模式”。开发时使用 `npm run dev`。

这是个人电脑上的本地应用，`npm start` 使用 Vite 本地预览与文件接口；不是公网托管服务。不要只上传 `dist/`，静态文件不能读取本机工作区。

## 五个页面

页面视觉由 Gemini 设计（2026-12），配色和姊妹项目 [策略可视化（strategy-visualizer）](https://github.com/Benboerba620/strategy-visualizer) 的看板一致，跟随系统深浅色，手机上侧栏变成底部导航。

- **总览**：持仓（连接 Cockpit 时加组合概况）、本周信号前 5、最近材料。
- **信号**：价值回归的筛选结果——A 股和港股里估值处于自己 10 年低位、现金流过关的公司。漏斗、PE 对 ROIC 散点图、结果表；在本工作区持仓或行情名单里的股票标「持仓里有」「关注中」；「看详情」跳到价值回归自己的看板。没装或没有结果时只给安装说明，不显示替代数据。见下面「连接价值回归」。
- **市场**：持仓与关注标的，1D / 5D / 1M / 3M 涨跌、已有历史走势、均线偏离、仓位和每个标的的日期 / 来源。缺失的数据保持空白，不计算替代值。点一行，右侧抽屉列出重点关联材料与正文提及，逐条显示匹配依据；这只股票如果通过了价值回归筛选，也会标出来。
- **阅读**：按分类和标题 / 路径搜索日报、研究、播客、复盘与知识材料，在页面里直接读 Markdown 正文、表格和代码块。支持标准 Markdown 图片、本地 `.md` 相对链接与「返回上一篇」；外部网页链接在新窗口打开。
- **设置**：读取来源、切换 Hub 工作区或恢复演示、价值回归的位置和状态、数据源状态。

## 连接价值回归

看板只读价值回归已经算好的 `data/out/run.json` 和 `config/settings.yaml` 里的端口，不运行它。找的位置：

1. 环境变量 `HUB_AVR_DIR`（已经单独装过价值回归的用户用这个）；
2. 没设时，找工作区里的 `tools/value-reversion/`（`INSTALL-FOR-AI.md` Step 6.5 装在这里）。

演示工作区 `sample-workspace/tools/value-reversion/` 里放的是价值回归 `demo` 命令生成的虚构公司结果。股票代码写法不同（`0700.HK` 和 `00700.HK`、`.SS` 和 `.SH`）由 `lib/ticker.ts` 统一后再对。

每 30 秒重新读取，也可以手动刷新。刷新只读取已有结果，不重新抓取行情或运行 Agent。没有“开始研究”、复制执行指令、进程扫描或交易写入接口。

## 连接现有 Hub 工作区

先按 [安装协议](../INSTALL-FOR-AI.md) 创建工作区，再在“设置”中输入包含 `workspace/workspace-config.md` 的目录完整路径。此选择仅在当前服务会话有效，重启后恢复默认。常规文档来源为 `output/`、`hypothesis/`、`evidence/`、`wiki/` 和 `portfolio/journal/`；持仓账本来自 `portfolio/holdings.csv`。

固定目录（macOS / Linux）：

```bash
HUB_WORKSPACE_ROOT="/absolute/path/to/workspace" npm start
```

Windows PowerShell：

```powershell
$env:HUB_WORKSPACE_ROOT = "C:\path\to\workspace"
npm start
```

本地行情读取 `output/daily-watch/market-data.json`。可保存 `fetch_market_data.py` 的 JSON 输出到该路径，或由现有流程生成；UI 自身不抓取行情。支持其中的 `quotes`、`meta.fetched_at`、`ticker`、`price`、`change_pct`、`source` 与 `tradeDate`；多周期走势只有输入快照含相应数据时才显示。没有行情文件时仍能阅读日报。价格保留来源的原币口径。

## 连接已有 Cockpit

```bash
HUB_COCKPIT_URL="http://127.0.0.1:7788" npm start
```

仅接受本机 HTTP 地址。只读取已有 Cockpit 的 `/health`、`/api/state`、`/api/daily`、`/api/board`、`/api/library` 、`/api/docs` 和 `/api/read`，不调用生成、更新、派活或交易接口。连接时材料搜索使用 Cockpit 目录；最多返回 2000 篇匹配结果，超过后提示缩小搜索范围。

Cockpit 断开时明确提示错误，不替换为演示行情或演示材料。启用 Cockpit 时不允许切换本地目录，避免混合数据。此桥只适用于已有独立 Cockpit 的用户；一般用户可直接读取 Hub 工作区。

## 验证

```bash
npm run lint
npm run build
npm test
npm audit
```

测试覆盖构建版接口、工作区切换、材料搜索、关联匹配、图片与文档链接、行情缺失与零涨跌、路径边界，以及已移除的执行接口返回 404。源码、锁文件与虚构样例可入库；私有 `demo-workspace/`、环境配置、依赖和构建产物均忽略。

## 标的关联与附件

独立工作区按 frontmatter 的 `ticker` / `tickers` / `symbol` / `symbols`、标题、路径和正文匹配；标签及标题路径命中归入“重点关联”，正文命中归入“正文提及”。Cockpit 模式复用原有标的资料索引。相关内容不代表支持某个结论，也不能当成涨跌原因。

本地图片支持 PNG、JPEG、GIF、WebP、AVIF，单张不超过 12 MB；不读取工作区外路径、隐藏目录或越界符号链接。文档内标准 Markdown 相对链接可在阅读窗口继续打开，并返回上一篇。暂不解析 Obsidian 双链 `[[...]]`。远程 HTTP(S) 图片由浏览器直接加载，无法访问时显示提示。

Cockpit 模式如需显示原文的本地图片，应同时指定其工作区根目录：

```bash
HUB_COCKPIT_URL="http://127.0.0.1:7788" HUB_COCKPIT_WORKSPACE_ROOT="/absolute/path/to/cockpit-workspace" npm start
```

未设置此目录时，Cockpit 的正文和关联材料仍可读，本地图片提示不可用；不会自动扩大附件读取范围。
