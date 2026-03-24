@echo off
chcp 65001 >nul 2>&1
title 塔防游戏 - 启动器
color 0B
cls

echo.
echo  ================================================
echo.
echo        塔   防   游   戏   启   动   器
echo.
echo  ================================================
echo.

:: ── 检查 Node.js ──────────────────────────────────
echo   [ 1 / 3 ]  检查 Node.js 环境...
where node >nul 2>&1
if %errorlevel% neq 0 (
    color 4E
    echo.
    echo   [!] 未找到 Node.js，请先安装：
    echo       https://nodejs.org  （选 LTS 版本）
    echo.
    echo   安装完成后重新双击 launch.bat 即可启动。
    echo.
    pause
    exit /b 1
)
for /f "tokens=*" %%v in ('node --version') do set NV=%%v
echo   [√] Node.js %NV%

:: ── 释放端口 ──────────────────────────────────────
echo   [ 2 / 3 ]  释放端口 5500...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 5500 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1
echo   [√] 端口就绪

:: ── 启动服务器（最小化窗口）──────────────────────
echo   [ 3 / 3 ]  启动游戏服务器...
start "塔防-服务器" /min cmd /k "node "%~dp0server.js""

:: 等待服务器就绪后打开浏览器
timeout /t 2 /nobreak >nul
echo   [√] 打开浏览器...
start "" http://127.0.0.1:5500

echo.
echo  ================================================
echo.
echo    游戏已在浏览器中打开！
echo.
echo    地址：http://127.0.0.1:5500
echo.
echo    提示：按任意键将停止服务器并退出
echo.
echo  ================================================
echo.
pause >nul

:: ── 清理：停止服务器 ──────────────────────────────
echo.
echo   正在停止服务器...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 5500 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1
echo   已关闭，再见！
timeout /t 1 /nobreak >nul
