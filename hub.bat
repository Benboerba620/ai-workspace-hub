@echo off
chcp 65001 >nul
setlocal
rem 双击打开看板（http://127.0.0.1:3000/）。读的是一键安装时记下的工作区（.hub-workspace 文件）。
rem 要临时看别的工作区：先 set HUB_WORKSPACE_ROOT=D:\路径 再运行 hub.bat
cd /d "%~dp0"
set "URL=http://127.0.0.1:3000/"
if "%HUB_WORKSPACE_ROOT%"=="" if exist ".hub-workspace" set /p HUB_WORKSPACE_ROOT=<".hub-workspace"
if not "%HUB_WORKSPACE_ROOT%"=="" if not exist "%HUB_WORKSPACE_ROOT%\workspace\workspace-config.md" set "HUB_WORKSPACE_ROOT="
if "%HUB_WORKSPACE_ROOT%"=="" echo 没找到你的工作区，先用演示数据打开。装工作区：双击 install.bat

rem 已经开着同一个看板就只打开浏览器，不再起第二个
powershell -NoProfile -Command "try { $r = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%URL%api/settings').Content | ConvertFrom-Json } catch { exit 1 }; if ($env:HUB_WORKSPACE_ROOT -and ([IO.Path]::GetFullPath($r.rootPath) -ne [IO.Path]::GetFullPath($env:HUB_WORKSPACE_ROOT))) { Write-Host ('[提醒] 3000 端口上已经开着一个看板，但它读的是 ' + $r.rootPath + '，不是你的工作区。在它的「设置」页「切换工作区」粘贴 ' + $env:HUB_WORKSPACE_ROOT + '，或关掉那个看板的窗口再打开一次。') } else { Write-Host '看板已经开着，直接打开浏览器' }; exit 0"
if not errorlevel 1 (
  start "" "%URL%"
  exit /b 0
)
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }" >nul 2>&1
if not errorlevel 1 (
  echo [打不开] 3000 端口被别的程序占着。关掉它再试，或把这句话发给你的 AI：「hub.bat 说 3000 端口被占，帮我看是谁占的」。
  pause
  exit /b 1
)

where node >nul 2>&1 || goto nonode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)" || goto nonode
cd hub-ui
if not exist node_modules (
  call npm ci --no-audit --no-fund --loglevel=error || call npm ci --no-audit --no-fund --loglevel=error --registry https://registry.npmmirror.com || goto fail
)
if not exist dist\index.html (call npm run build --silent || goto fail)
echo 看板：%URL% （关掉这个窗口就关掉看板）
if not "%HUB_WORKSPACE_ROOT%"=="" echo 工作区：%HUB_WORKSPACE_ROOT%
start "" /b powershell -NoProfile -Command "Start-Sleep 3; Start-Process '%URL%'"
call npm start --silent
exit /b 0

:nonode
echo [打不开] 看板要 Node.js 22.18+。到 https://nodejs.org 下载 LTS 版装好，再双击 install.bat。
pause
exit /b 1
:fail
echo [打不开] 看板没构建成功，把上面的报错发给你的 AI。
pause
exit /b 1
