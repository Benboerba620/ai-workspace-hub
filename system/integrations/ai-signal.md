# ai-signal 内部接线说明

> AI Signal 是独立项目：[ai-signal](https://github.com/Benboerba620/ai-signal)。中央每天抓取 AI 一线人物的播客、X 推文和三家 AI 实验室的官方博客，发成公开 JSON；用户这边的 Agent 读 JSON、写日报。用户不用填内容类 API key。
> 代码不复制进 Hub。一键安装时放在工作区的 `tools/ai-signal/`（已在 `.gitignore` 里，它自己是一个 git 仓库，以后在里面 `git pull` 升级）；没装时 Agent 按下面「没装时」补装。

## 接线

```text
ai-signal 中央 JSON（GitHub，国内有 CDN 镜像）
  → tools/ai-signal/scripts/prepare_digest.py --out workspace/cache/ai-signal
  → Agent 读 payload.json，按 ai-signal 的 prompts/ 写中文日报
  → output/ai-signal/YYYY-MM/YYYY-MM-DD.md（看板「阅读」页显示为「AI 信号」）
```

用户说「精读 P2」时，Agent 按 ai-signal 的 `references/content-delivery-digest-run.md` 取这一期全文字幕，精读结果按 `system/skills/podcast.md` 写进 `wiki/sources/`。

## 写入契约

| 输出 | 路径 | 说明 |
|------|------|------|
| 中间数据 | `workspace/cache/ai-signal/` | `payload.json` 和字幕缓存，可随时删 |
| 日报 | `output/ai-signal/YYYY-MM/YYYY-MM-DD.md` | 一天一份，frontmatter 写 `type: ai-signal` 和 `date` |
| 精读 | `wiki/sources/` | 只有用户要求展开某一条时才写 |

日报里提到股票池里的公司时，只在日报里标出来；要变成证据，按 `system/skills/daily-watch.md` 的证据规则另建 `evidence/` 文件，不自动改假设。

## 没装时

```bash
git clone --depth 1 https://github.com/Benboerba620/ai-signal.git tools/ai-signal
python3 -m pip install -r tools/ai-signal/requirements.txt
```

GitHub 连不上时用 ai-signal `references/auto-install-zero-command-line.md` 里的镜像地址。

## workspace-config 记录

```markdown
### ai-signal
- status: enabled
- project_path: ./tools/ai-signal
- writes_to: output/ai-signal/
```
