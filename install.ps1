# 一键安装（Windows）。在 PowerShell 里粘贴运行：
#
#   irm https://raw.githubusercontent.com/Benboerba620/ai-workspace-hub/main/install.ps1 | iex
#
# 也可以在下载好的 ai-workspace-hub 文件夹里双击 install.bat。
#
# 装完有两个文件夹，放在一起：
#   ai-workspace-hub\   程序（看板、安装器）。以后双击里面的 hub.bat 打开看板。
#   my-ai-workspace\    你的工作区（研究、假设、证据、股票池都在这里）。在这里打开你的 AI。
#
# 做的事：找 Python 3.10+（没有就用 winget 装 3.12）→ 下载程序 → 建工作区并装入门配置
#        → 工作区里建 .venv 并装依赖 → 检查 → 装 AI Signal 和策略可视化 → 有 Node.js 22.18+ 就构建看板 → 打开看板。
# 选项（先在 PowerShell 里设好再运行）：
#   $env:HUB_WORKSPACE = "D:\路径"   工作区放在别处（默认：程序文件夹旁边的 my-ai-workspace）
#   $env:HUB_NO_STRATEGY = "1"       不装策略可视化
#   $env:HUB_NO_SERVE = "1"          装完不自动打开看板（让 AI 代装时用）
# 卸载：删掉这两个文件夹即可（winget 装的 Python 除外）。

function Install-AiWorkspaceHub {
    $ErrorActionPreference = 'Continue'
    $ProgressPreference = 'SilentlyContinue'
    $Repo = 'Benboerba620/ai-workspace-hub'
    $Name = 'ai-workspace-hub'
    $PipMirror = 'https://pypi.tuna.tsinghua.edu.cn/simple'
    $NpmMirror = 'https://registry.npmmirror.com'
    $env:PYTHONUTF8 = '1'
    try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
    try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

    function Say($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }
    function Warn($m) { Write-Host "[提醒] $m" -ForegroundColor Yellow }
    function Fail($m) { Write-Host "`n[没装好] $m" -ForegroundColor Red; throw 'HUB_INSTALL_FAILED' }

    # Windows 自带的 python.exe 可能只是「去应用商店安装」的占位程序，必须真的运行一次才知道能不能用。
    # 要 64 位、3.10 以上；ARM 芯片的 Windows 要 3.12 以上（旧版没有依赖的现成安装包）。
    function Find-Python {
        $candidates = @(
            @{ Exe = 'py'; Pre = @('-3') },
            @{ Exe = 'python'; Pre = @() },
            @{ Exe = 'python3'; Pre = @() },
            @{ Exe = "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe"; Pre = @() },
            @{ Exe = "$env:LOCALAPPDATA\Programs\Python\Launcher\py.exe"; Pre = @('-3') }
        )
        foreach ($c in $candidates) {
            try {
                $out = & $c.Exe @($c.Pre) -c "import sys, struct, platform; arm = platform.machine().lower() in ('arm64', 'aarch64'); ok = sys.version_info >= ((3, 12) if arm else (3, 10)) and struct.calcsize('P') == 8; print('ok' if ok else 'no'); sys.exit(0 if ok else 1)" 2>$null
                if ($LASTEXITCODE -eq 0 -and "$out" -match 'ok') { return $c }
            } catch {}
        }
        return $null
    }

    # 下载一个 GitHub 仓库：git 试两次，不行再下压缩包（试三次）。已存在就跳过。成功返回 $true。
    function Get-Repo($repo, $dest) {
        if ((Test-Path (Join-Path $dest '.git')) -or (Test-Path (Join-Path $dest 'README.md'))) { Write-Host "已有 $dest，跳过下载（要更新：进去运行 git pull）"; return $true }
        if (Test-Path $dest) { Warn "$dest 已存在但不完整，先删掉重下"; Remove-Item -Recurse -Force $dest }
        if (Get-Command git -ErrorAction SilentlyContinue) {
            for ($i = 1; $i -le 2; $i++) {
                git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 clone -q --depth 1 "https://github.com/$repo.git" $dest
                if ($LASTEXITCODE -eq 0) { return $true }
                if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
                Write-Host "git 下载没成功（第 $i 次）"
            }
        }
        Write-Host '改为下载压缩包'
        $leaf = ($repo -split '/')[1]
        $zip = Join-Path $env:TEMP "$leaf-main.zip"
        $tmp = Join-Path $env:TEMP "$leaf-unzip"
        for ($i = 1; $i -le 3; $i++) {
            try {
                Invoke-WebRequest -UseBasicParsing -Uri "https://codeload.github.com/$repo/zip/refs/heads/main" -OutFile $zip -TimeoutSec 300
                if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
                Expand-Archive -Path $zip -DestinationPath $tmp -Force
                Move-Item -Path (Join-Path $tmp "$leaf-main") -Destination $dest
                Remove-Item -Force $zip; Remove-Item -Recurse -Force $tmp
                return $true
            } catch { Write-Host "压缩包下载没成功（第 $i 次）：$($_.Exception.Message)" }
        }
        return $false
    }

    function Test-Node {
        if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
        node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)" 2>$null
        return ($LASTEXITCODE -eq 0)
    }

    try {
        Say '第 1 步：找 Python 3.10+'
        $py = Find-Python
        if (-not $py) {
            if (Get-Command winget -ErrorAction SilentlyContinue) {
                Write-Host '没找到可用的 Python（要 64 位、3.10 以上），用 winget 安装 Python 3.12（只装给当前用户，不需要管理员）'
                winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
                $env:Path = [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + [Environment]::GetEnvironmentVariable('Path', 'Machine')
                $py = Find-Python
            }
            if (-not $py) { Fail '没找到 Python。请到 https://www.python.org/downloads/ 下载 Python 3.12，安装时勾选「Add python.exe to PATH」，装完开一个新的 PowerShell 再运行一次。' }
        }
        Write-Host "用 $(& $py.Exe @($py.Pre) --version 2>&1)"

        Say '第 2 步：准备程序文件'
        if (Test-Path '.\system\scripts\install_workspace.py') { $here = (Get-Location).Path }
        elseif ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot 'system\scripts\install_workspace.py'))) { $here = $PSScriptRoot }
        else {
            $here = Join-Path (Get-Location).Path $Name
            if (-not (Get-Repo $Repo $here)) { Fail '下载失败：连 GitHub 不稳定。过几分钟再运行一次；还不行就开代理，或在浏览器打开 https://github.com/Benboerba620/ai-workspace-hub 点「Code → Download ZIP」，解压后双击 install.bat。' }
        }
        Set-Location $here
        Write-Host "程序在：$here"

        # 工作区：环境变量 > 上次装的位置 > 程序文件夹旁边的 my-ai-workspace
        $marker = Join-Path $here '.hub-workspace'
        $ws = $env:HUB_WORKSPACE
        if (-not $ws -and (Test-Path $marker)) { $ws = (Get-Content -Encoding UTF8 $marker | Select-Object -First 1).Trim() }
        if (-not $ws) { $ws = Join-Path (Split-Path $here -Parent) 'my-ai-workspace' }
        $ws = [IO.Path]::GetFullPath($ws)

        Say '第 3 步：建工作区，装入门配置'
        if (Test-Path (Join-Path $ws 'workspace\.hub-state.json')) {
            Write-Host "工作区已经装过：$ws，不动里面的文件（升级跟 AI 说「升级工作区」）"
        } else {
            & $py.Exe @($py.Pre) system\scripts\install_workspace.py --source $here --target $ws --starter --name my-ai-workspace
            if ($LASTEXITCODE -ne 0) { Fail '工作区没建成，看上面的报错。目标文件夹不是空的话，先设 $env:HUB_WORKSPACE = "新路径" 再运行。' }
        }
        [IO.File]::WriteAllText($marker, "$ws`n", (New-Object Text.UTF8Encoding $false))
        Write-Host "工作区在：$ws"

        Say '第 4 步：在工作区里建独立 Python 环境（.venv），装依赖（第一次约 1~3 分钟）'
        $vpy = Join-Path $ws '.venv\Scripts\python.exe'
        if (-not (Test-Path $vpy)) {
            & $py.Exe @($py.Pre) -m venv (Join-Path $ws '.venv')
            if (-not (Test-Path $vpy)) { Fail '建不了 Python 环境（python -m venv 失败）。把上面的报错发给你的 AI。' }
        }
        & $vpy -m pip install -q --upgrade pip 2>$null | Out-Null
        $req = Join-Path $ws 'requirements.txt'
        & $vpy -m pip install -q -r $req
        if ($LASTEXITCODE -ne 0) {
            Write-Host '从默认源安装失败，换清华镜像再试一次'
            & $vpy -m pip install -q -r $req -i $PipMirror
            if ($LASTEXITCODE -ne 0) { Warn '依赖没装上：基础功能照样能用；行情日报要等依赖装好。把上面的报错发给你的 AI。' }
        }

        Say '第 5 步：检查工作区，取一次行情'
        & $vpy (Join-Path $ws 'system\scripts\check_workspace.py') --root $ws | Select-String -Pattern 'Core Mode result|FAIL'
        # 第一次装才跑：生成第一份日报骨架，并存行情快照给看板「市场」页。已经有日报就不跑，免得盖掉当天已补充的日报。
        $dw = Join-Path $ws 'output\daily-watch'
        $hasReport = (Test-Path (Join-Path $dw 'market-data.json')) -or ((Test-Path $dw) -and (Get-ChildItem $dw -Recurse -Filter *.md -ErrorAction SilentlyContinue | Select-Object -First 1))
        if (-not $hasReport) {
            & $vpy (Join-Path $ws 'tools\daily-watch\scripts\generate_daily_report.py') *> $null
            if ($LASTEXITCODE -eq 0) { Write-Host '取到行情：A 股、港股（东方财富，不用 key）和美股（Nasdaq，不用 key），看板「市场」页能看' }
            else { Warn '这次没取到行情（网络问题时常见），不影响其他功能。以后跟 AI 说「生成今天的日报」再取。' }
        }

        Say '第 6 步：装 AI Signal（AI 一线人物的播客、推文、官方博客，不用 key）'
        $sig = Join-Path $ws 'tools\ai-signal'
        if (Get-Repo 'Benboerba620/ai-signal' $sig) {
            & $vpy -m pip install -q -r (Join-Path $sig 'requirements.txt') 2>$null | Out-Null
            if ($LASTEXITCODE -ne 0) { & $vpy -m pip install -q -r (Join-Path $sig 'requirements.txt') -i $PipMirror 2>$null | Out-Null }
            if ($LASTEXITCODE -ne 0) { Warn 'AI Signal 的依赖没装上，用的时候 AI 会再装' }
        } else { Warn 'AI Signal 没下载下来，跳过。以后跟 AI 说「生成今天的 AI 一线日报」，它会再装。' }

        if ($env:HUB_NO_STRATEGY -ne '1') {
            Say '第 7 步：装策略可视化（看板「信号」页的数据，约 2~5 分钟）'
            $avr = Join-Path $ws 'tools\value-reversion'
            if (Get-Repo 'Benboerba620/visual-stock' $avr) {
                $old = $env:AVR_NO_SERVE; $env:AVR_NO_SERVE = '1'
                Push-Location $avr
                try { iex ([IO.File]::ReadAllText((Join-Path $avr 'install.ps1'), [Text.Encoding]::UTF8)) } catch { Warn "策略可视化没装好：$_" }
                Pop-Location
                $env:AVR_NO_SERVE = $old
            } else { Warn '策略可视化没下载下来，跳过。' }
        } else { Say '第 7 步：按你的要求跳过策略可视化' }

        Say '第 8 步：构建看板（需要 Node.js 22.18+）'
        $nodeOk = Test-Node
        if ($nodeOk) {
            Push-Location (Join-Path $here 'hub-ui')
            npm ci --no-audit --no-fund --loglevel=error
            if ($LASTEXITCODE -ne 0) { Write-Host '从默认源安装失败，换国内镜像再试一次'; npm ci --no-audit --no-fund --loglevel=error --registry $NpmMirror }
            if ($LASTEXITCODE -ne 0) { $nodeOk = $false; Warn '看板依赖装不上，把上面的报错发给你的 AI。' }
            else { npm run build --silent | Out-Null; if ($LASTEXITCODE -ne 0) { $nodeOk = $false; Warn '看板构建失败，把上面的报错发给你的 AI。' } }
            Pop-Location
        } else { Warn '没有 Node.js 22.18+，先跳过看板。到 https://nodejs.org 下载 LTS 版装好，再双击一次 install.bat（已装好的部分会跳过）。' }

        Write-Host ''
        Write-Host '装好了。' -ForegroundColor Green
        Write-Host "  工作区：$ws"
        Write-Host '    在这个文件夹里打开你的 AI（Claude Code、Codex 等），先说「看看现在该做什么」。'
        Write-Host "  看板：双击 $here\hub.bat，浏览器打开 http://127.0.0.1:3000/"
        Write-Host '    第一次用先看「设置」页的新手手册。'

        if ($nodeOk -and $env:HUB_NO_SERVE -ne '1') {
            Say '打开看板（关掉窗口就关掉看板）'
            & cmd /c (Join-Path $here 'hub.bat')
        }
    } catch {
        if ("$_" -ne 'HUB_INSTALL_FAILED') {
            Write-Host "`n[没装好] 出了意外：$_" -ForegroundColor Red
            Write-Host '把上面的内容发给你的 AI 或提 issue：https://github.com/Benboerba620/ai-workspace-hub/issues'
        }
        $global:LASTEXITCODE = 1
    }
}

Install-AiWorkspaceHub
