@echo off
setlocal EnableExtensions
title Install Blog Studio
chcp 65001 >nul

rem One-time setup of Blog Studio on Windows 10 or 11. Safe to run again: it only adds
rem what is missing and updates the existing copy.
set "REPO_URL=https://github.com/mmcode-hub/muralisvault.git"
rem Not under Documents: Windows often syncs Documents to OneDrive, which locks Git files.
set "SITE_DIR=%USERPROFILE%\MuralisVault"
set "BS_LAUNCHER=%SITE_DIR%\tools\blog-studio\windows\Blog Studio.cmd"
set "BS_ICON=%SITE_DIR%\tools\blog-studio\windows\blog-studio.ico"

echo.
echo   Installing Blog Studio for Murali's Vault
echo   -----------------------------------------
echo   This sets up what is needed to write and publish on muralisvault.in.
echo   It takes about 5 to 10 minutes. If Windows asks for permission, select Yes.
echo.

where winget >nul 2>nul
if errorlevel 1 goto :no_winget

where git >nul 2>nul
if errorlevel 1 call :install Git.Git Git
if errorlevel 1 goto :failed

where node >nul 2>nul
if errorlevel 1 call :install OpenJS.NodeJS.LTS Node.js
if errorlevel 1 goto :failed

rem Programs installed a moment ago are not on this window's PATH yet.
set "PATH=%ProgramFiles%\Git\cmd;%ProgramFiles%\nodejs;%PATH%"
git --version >nul 2>nul
if errorlevel 1 goto :restart_needed
node --version >nul 2>nul
if errorlevel 1 goto :restart_needed

if exist "%SITE_DIR%\.git" goto :update
echo   Downloading the website into %SITE_DIR%
git -c core.autocrlf=false clone --recurse-submodules "%REPO_URL%" "%SITE_DIR%"
if errorlevel 1 goto :failed
goto :shortcut

:update
echo   Blog Studio is already installed in %SITE_DIR%
echo   It updates itself each time it starts.

:shortcut
echo   Adding a Blog Studio shortcut to the desktop
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Blog Studio.lnk')); $s.TargetPath = $env:BS_LAUNCHER; $s.WorkingDirectory = $env:SITE_DIR; $s.IconLocation = $env:BS_ICON; $s.Description = 'Write and publish on muralisvault.in'; $s.Save()"
if errorlevel 1 echo   The shortcut could not be created. Start "%BS_LAUNCHER%" instead.

echo.
echo   Installed. Starting Blog Studio for the first time; this takes a few minutes.
echo   Next time, double-click Blog Studio on the desktop.
echo.
call "%BS_LAUNCHER%"
exit /b 0

:install
echo   Installing %2
winget install --id %1 --exact --source winget --accept-package-agreements --accept-source-agreements
exit /b %errorlevel%

:no_winget
echo   This computer is missing the Windows package installer, winget.
echo   Open the Microsoft Store, install or update "App Installer", then run this file again.
goto :stop

:restart_needed
echo   Git or Node.js was installed, but Windows needs a fresh start to find it.
echo   Restart the computer, then run this file again.
goto :stop

:failed
echo.
echo   Something went wrong. Take a photo of this window and send it to the site maintainer.

:stop
echo.
pause
exit /b 1
