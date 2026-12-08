#!/usr/bin/env bash
# 一键安装（macOS / Linux）
#
#   curl -fsSL https://raw.githubusercontent.com/Benboerba620/ai-workspace-hub/main/install.sh | bash
#
# 也可以在下载好的 ai-workspace-hub 文件夹里运行：bash install.sh
#
# 装完有两个文件夹，放在一起：
#   ai-workspace-hub/   程序（看板、安装器）。以后双击里面的 hub.command 打开看板。
#   my-ai-workspace/    你的工作区（研究、假设、证据、股票池都在这里）。在这里打开你的 AI。
#
# 做的事：找 Python 3.10+ → 下载程序 → 建工作区并装入门配置（17 只股票的股票池、宁德时代完整例子）
#        → 工作区里建独立 Python 环境 .venv 并装依赖 → 检查 → 装 AI Signal 和策略可视化
#        → 有 Node.js 22.18+ 就构建看板 → 打开看板。
# 选项：
#   --workspace 路径   工作区放在别处（默认：程序文件夹旁边的 my-ai-workspace）
#   --no-strategy      不装策略可视化（看板「信号」页会是空的）
#   --no-serve         装完不自动打开看板（让 AI 代装时用）；也可以设环境变量 HUB_NO_SERVE=1
# 卸载：删掉这两个文件夹即可，不改系统里的任何东西。
set -u

REPO="Benboerba620/ai-workspace-hub"
NAME="ai-workspace-hub"
PIP_MIRROR="https://pypi.tuna.tsinghua.edu.cn/simple"
NPM_MIRROR="https://registry.npmmirror.com"
SERVE=1
STRATEGY=1
WS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --no-serve) SERVE=0 ;;
    --no-strategy) STRATEGY=0 ;;
    --workspace) shift; WS="${1:-}" ;;
    --workspace=*) WS="${1#*=}" ;;
  esac
  shift
done
[ "${HUB_NO_SERVE:-0}" = "1" ] && SERVE=0

say() { printf '\n==> %s\n' "$1"; }
warn() { printf '[提醒] %s\n' "$1"; }
fail() { printf '\n[没装好] %s\n' "$1" >&2; exit 1; }

# 下载一个 GitHub 仓库到指定文件夹：git 试两次（太慢就断开重来），不行再下压缩包。已存在就跳过。
fetch_repo() {
  repo="$1"; dest="$2"
  if [ -e "$dest/.git" ] || [ -f "$dest/README.md" ]; then echo "已有 ${dest}，跳过下载（要更新：cd 进去运行 git pull）"; return 0; fi
  [ -e "$dest" ] && { warn "$dest 已存在但不完整，先删掉重下"; rm -rf "$dest"; }
  if git --version >/dev/null 2>&1; then
    for i in 1 2; do
      if git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 clone -q --depth 1 "https://github.com/$repo.git" "$dest"; then return 0; fi
      rm -rf "$dest"; echo "git 下载没成功（第 $i 次）"
    done
  fi
  echo "改为下载压缩包"
  tmp="$(mktemp -d)"
  if curl -fsSL --retry 3 --connect-timeout 20 --max-time 300 "https://codeload.github.com/$repo/tar.gz/refs/heads/main" | tar xz -C "$tmp"; then
    mv "$tmp"/*-main "$dest" && rm -rf "$tmp" && return 0
  fi
  rm -rf "$tmp"; return 1
}

# 1. Python 3.10+
say "第 1 步：找 Python 3.10+"
PY=""
py_ok() { [ -n "$1" ] && command -v "$1" >/dev/null 2>&1 && "$1" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' >/dev/null 2>&1; }
# Mac 自带的 python3 是 3.9，所以还要找 python.org、Homebrew 和 uv 装的新版本
for c in python3.13 python3.12 python3.11 python3.10 python3 python \
         /Library/Frameworks/Python.framework/Versions/Current/bin/python3 \
         /opt/homebrew/bin/python3 /usr/local/bin/python3; do
  if py_ok "$c"; then PY="$c"; break; fi
done
if [ -z "$PY" ] && command -v uv >/dev/null 2>&1; then
  c="$(uv python find '>=3.10' 2>/dev/null || true)"
  if ! py_ok "$c"; then
    echo "用 uv 装一份 Python 3.12（只装给当前用户）"
    uv python install 3.12 >/dev/null 2>&1 || true
    c="$(uv python find '>=3.10' 2>/dev/null || true)"
  fi
  py_ok "$c" && PY="$c"
fi
if [ -z "$PY" ]; then
  if [ "$(uname)" = "Darwin" ]; then
    fail "没找到 Python 3.10 或更新的版本（Mac 自带的是 3.9，不够用）。到 https://www.python.org/downloads/ 下载安装 Python 3.12，再运行一次这条命令。"
  fi
  fail "没找到 Python 3.10+。请先安装（Ubuntu/Debian：sudo apt install python3 python3-venv），再运行一次。"
fi
echo "用 $("$PY" --version 2>&1)（$(command -v "$PY")）"

# 2. 程序文件
say "第 2 步：准备程序文件"
HERE=""
if [ -f "./system/scripts/install_workspace.py" ]; then
  HERE="$(pwd)"
elif [ -n "${BASH_SOURCE:-}" ] && [ -f "$(dirname "${BASH_SOURCE[0]}")/system/scripts/install_workspace.py" ]; then
  HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
else
  fetch_repo "$REPO" "$(pwd)/$NAME" || fail "下载失败：连 GitHub 不稳定。过几分钟再运行一次；还不行就开代理。"
  HERE="$(pwd)/$NAME"
fi
cd "$HERE" || fail "进不去 $HERE"
echo "程序在：$HERE"

# 3. 工作区：命令行指定 > 上次装的位置 > 程序文件夹旁边的 my-ai-workspace
if [ -z "$WS" ] && [ -f "$HERE/.hub-workspace" ]; then WS="$(head -n 1 "$HERE/.hub-workspace")"; fi
[ -z "$WS" ] && WS="$(dirname "$HERE")/my-ai-workspace"
case "$WS" in /*) ;; *) WS="$(pwd)/$WS" ;; esac
say "第 3 步：建工作区，装入门配置"
if [ -f "$WS/workspace/.hub-state.json" ]; then
  echo "工作区已经装过：${WS}，不动里面的文件（升级跟 AI 说「升级工作区」）"
else
  "$PY" system/scripts/install_workspace.py --source "$HERE" --target "$WS" --starter --name "my-ai-workspace" ||
    fail "工作区没建成，看上面的报错。目标文件夹不是空的话，换一个位置：bash install.sh --workspace 新路径"
fi
printf '%s\n' "$WS" > "$HERE/.hub-workspace"
echo "工作区在：$WS"

say "第 4 步：在工作区里建独立 Python 环境（.venv），装依赖（第一次约 1~3 分钟）"
if [ ! -x "$WS/.venv/bin/python" ]; then
  "$PY" -m venv "$WS/.venv" || fail "建不了 Python 环境。Ubuntu/Debian 请先运行：sudo apt install python3-venv"
fi
VPY="$WS/.venv/bin/python"
"$VPY" -m pip install -q --upgrade pip >/dev/null 2>&1 || true
if ! "$VPY" -m pip install -q -r "$WS/requirements.txt"; then
  echo "从默认源安装失败，换清华镜像再试一次"
  "$VPY" -m pip install -q -r "$WS/requirements.txt" -i "$PIP_MIRROR" || warn "依赖没装上：基础功能（整理材料、写研究和假设）照样能用；行情日报要等依赖装好。把上面的报错发给你的 AI。"
fi

say "第 5 步：检查工作区，取一次行情"
"$VPY" "$WS/system/scripts/check_workspace.py" --root "$WS" | grep -E "Core Mode result|FAIL" || true
# 第一次装才跑：生成第一份日报骨架，并存行情快照给看板「市场」页。已经有日报就不跑，免得盖掉当天已补充的日报。
if [ ! -f "$WS/output/daily-watch/market-data.json" ] && [ -z "$(find "$WS/output/daily-watch" -name '*.md' 2>/dev/null | head -n 1)" ]; then
  if "$VPY" "$WS/tools/daily-watch/scripts/generate_daily_report.py" >/dev/null 2>&1; then
    echo "取到行情：A 股、港股（东方财富，不用 key）和美股（Nasdaq，不用 key），看板「市场」页能看"
  else
    warn "这次没取到行情（网络问题时常见），不影响其他功能。以后跟 AI 说「生成今天的日报」再取。"
  fi
fi

say "第 6 步：装 AI Signal（AI 一线人物的播客、推文、官方博客，不用 key）"
if fetch_repo "Benboerba620/ai-signal" "$WS/tools/ai-signal"; then
  "$VPY" -m pip install -q -r "$WS/tools/ai-signal/requirements.txt" >/dev/null 2>&1 ||
    "$VPY" -m pip install -q -r "$WS/tools/ai-signal/requirements.txt" -i "$PIP_MIRROR" >/dev/null 2>&1 || warn "AI Signal 的依赖没装上，用的时候 AI 会再装"
else
  warn "AI Signal 没下载下来，跳过。以后跟 AI 说「生成今天的 AI 一线日报」，它会再装。"
fi

if [ "$STRATEGY" = "1" ]; then
  say "第 7 步：装策略可视化（看板「信号」页的数据，约 2~5 分钟）"
  if fetch_repo "Benboerba620/visual-stock" "$WS/tools/value-reversion"; then
    (cd "$WS/tools/value-reversion" && bash install.sh --no-serve) || warn "策略可视化没装好，「信号」页会是空的。以后在 $WS/tools/value-reversion 里运行 bash install.sh 补装。"
  else
    warn "策略可视化没下载下来，跳过。"
  fi
else
  say "第 7 步：按你的要求跳过策略可视化"
fi

say "第 8 步：构建看板（需要 Node.js 22.18+）"
NODE_OK=0
if command -v node >/dev/null 2>&1 &&
   node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' 2>/dev/null; then
  NODE_OK=1
  cd "$HERE/hub-ui" || fail "找不到 $HERE/hub-ui"
  if ! npm ci --no-audit --no-fund --loglevel=error; then
    echo "从默认源安装失败，换国内镜像再试一次"
    npm ci --no-audit --no-fund --loglevel=error --registry "$NPM_MIRROR" || { NODE_OK=0; warn "看板依赖装不上，把上面的报错发给你的 AI。"; }
  fi
  [ "$NODE_OK" = "1" ] && { npm run build --silent >/dev/null || { NODE_OK=0; warn "看板构建失败，把上面的报错发给你的 AI。"; }; }
  cd "$HERE" || true
else
  warn "没有 Node.js 22.18+，先跳过看板。到 https://nodejs.org 下载 LTS 版装好，再运行一次 bash install.sh（已装好的部分会跳过）。"
fi
chmod +x hub.sh hub.command 2>/dev/null || true

cat <<EOF

装好了。
  工作区：$WS
    在这个文件夹里打开你的 AI（Claude Code、Codex 等），先说「看看现在该做什么」。
  看板：双击 $HERE/hub.command（或运行 ./hub.sh），浏览器打开 http://127.0.0.1:3000/
    第一次用先看「设置」页的新手手册。
EOF
[ "$NODE_OK" = "1" ] || echo "  （看板要 Node.js 22.18+，装好后再运行一次 bash install.sh）"

if [ "$SERVE" = "1" ] && [ "$NODE_OK" = "1" ]; then
  say "打开看板（按 Ctrl+C 关闭）"
  exec ./hub.sh
fi
