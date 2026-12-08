@echo off
chcp 65001 >nul
rem 双击安装（Windows）：按 UTF-8 读入同一文件夹里的 install.ps1 再执行
rem （不用 -File：Windows PowerShell 5.1 会把没有 BOM 的脚本按 GBK 读，中文变乱码；加了 BOM 又会让 irm ^| iex 那条路报错）
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "iex ([IO.File]::ReadAllText('%~dp0install.ps1', [Text.Encoding]::UTF8))"
if not "%HUB_NO_SERVE%"=="1" pause
