#!/usr/bin/env bash
# 打开看板（http://127.0.0.1:3000/）。读的是一键安装时记下的工作区（.hub-workspace 文件）；
# 要临时看别的工作区：HUB_WORKSPACE_ROOT=/路径 ./hub.sh
cd "$(dirname "$0")" || exit 1
HERE="$(pwd)"
URL="http://127.0.0.1:3000/"
WS="${HUB_WORKSPACE_ROOT:-}"
[ -z "$WS" ] && [ -f .hub-workspace ] && WS="$(head -n 1 .hub-workspace)"
if [ -z "$WS" ] || [ ! -f "$WS/workspace/workspace-config.md" ]; then
  echo "没找到你的工作区，先用演示数据打开。装工作区：bash install.sh"
  WS=""
fi

open_browser() { (command -v open >/dev/null && open "$1") || (command -v xdg-open >/dev/null && xdg-open "$1") || echo "在浏览器打开 $1"; }

# 已经开着同一个看板就只打开浏览器，不再起第二个
running="$(curl -fsS --max-time 2 -H 'Host: 127.0.0.1:3000' "${URL}api/settings" 2>/dev/null || true)"
if [ -n "$running" ]; then
  if [ -n "$WS" ] && ! printf '%s' "$running" | grep -qF "\"rootPath\":\"$WS\""; then
    echo "[提醒] 3000 端口上已经开着一个看板，但它读的不是你的工作区（${WS}）。"
    echo "       在那个看板的「设置」页「切换工作区」粘贴上面的路径；或者关掉那个看板的窗口，再打开一次。"
  else
    echo "看板已经开着，直接打开浏览器"
  fi
  open_browser "$URL"; exit 0
fi
if lsof -nP -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "[打不开] 3000 端口被别的程序占着。关掉它再试，或把这句话发给你的 AI：「hub.sh 说 3000 端口被占，帮我看是谁占的」。"
  exit 1
fi

if ! command -v node >/dev/null 2>&1 ||
   ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' 2>/dev/null; then
  echo "[打不开] 看板要 Node.js 22.18+。到 https://nodejs.org 下载 LTS 版装好，再运行 bash install.sh。"
  exit 1
fi
cd hub-ui || exit 1
if [ ! -d node_modules ]; then npm ci --no-audit --no-fund --loglevel=error || npm ci --no-audit --no-fund --loglevel=error --registry https://registry.npmmirror.com || exit 1; fi
if [ ! -f dist/index.html ]; then npm run build --silent || exit 1; fi

echo "看板：$URL （关掉这个窗口或按 Ctrl+C 就关掉看板）"
[ -n "$WS" ] && echo "工作区：$WS"
(sleep 2; open_browser "$URL") &
if [ -n "$WS" ]; then export HUB_WORKSPACE_ROOT="$WS"; fi
exec npm start --silent
