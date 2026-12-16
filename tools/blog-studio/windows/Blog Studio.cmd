@echo off
setlocal
title Blog Studio - Murali's Vault
chcp 65001 >nul
rem Starts Blog Studio. Keep this window open while writing; closing it stops Blog Studio.
cd /d "%~dp0..\..\.."
set "PATH=%ProgramFiles%\Git\cmd;%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if errorlevel 1 goto :missing
node tools\blog-studio\cli.mjs
if errorlevel 1 pause
exit /b

:missing
echo.
echo   Node.js is not installed. Run "Install Blog Studio.cmd" again.
echo.
pause
exit /b 1
