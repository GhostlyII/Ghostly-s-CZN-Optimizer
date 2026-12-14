@echo off
rem Runs every check (typecheck, tests, workflow tests, Rust tests) at low priority so the game stays smooth.
rem Writes a short summary for the maintainer to my-data\logs\checks-latest.txt. Nothing is launched and the game is never touched.
cd /d "%~dp0"
start "" /low /b /wait node scripts\run-checks.mjs %*
echo.
echo Done. Tell the maintainer "checks done" - the summary is in my-data\logs\checks-latest.txt
pause
