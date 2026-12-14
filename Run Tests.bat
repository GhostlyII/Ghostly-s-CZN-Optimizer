@echo off
rem Runs the automated test suite (game data, stat formulas, optimizer vs. brute force, import,
rem storage and UI tests). Use "npm run test:perf" for the slower large-inventory benchmarks.
setlocal EnableExtensions
cd /d "%~dp0"
title Ghostly's CZN Optimizer - tests

call :need_node || goto :fail
if not exist "node_modules\vitest" (
  echo Installing dependencies - this can take a few minutes...
  call npm ci || goto :fail
)
call npm test || goto :fail
echo.
echo All tests passed.
pause
exit /b 0

:need_node
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js was not found. Install the LTS version from https://nodejs.org/ and run this file again.
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo.
  echo npm was not found. Reinstall Node.js from https://nodejs.org/ and run this file again.
  exit /b 1
)
exit /b 0

:fail
echo.
echo Some tests failed or could not run. See the messages above.
pause
exit /b 1
