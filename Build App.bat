@echo off
rem Builds Ghostly's CZN Optimizer as one portable exe: release-tauri\<version>\Ghostlys-CZN-Optimizer-<version>.exe
rem Needs Node.js and Rust (rustup). The first build takes several minutes; later ones about two.
setlocal EnableExtensions
cd /d "%~dp0"
title Ghostly's CZN Optimizer - build
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where node >nul 2>nul || (echo Node.js was not found. Install it from https://nodejs.org/ & goto :fail)
where cargo >nul 2>nul || (echo Rust was not found. Install it from https://rustup.rs/ & goto :fail)
if not exist "node_modules\.bin\tauri.cmd" (
  echo Installing dependencies - this can take a few minutes...
  call npm ci || goto :fail
)
call npm run build || goto :fail
echo.
echo Done. The exe is in release-tauri\ under the version number.
pause
exit /b 0

:fail
echo.
echo The build did not finish. See the messages above.
pause
exit /b 1
