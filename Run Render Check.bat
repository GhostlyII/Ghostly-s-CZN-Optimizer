@echo off
rem Headless screenshots of the app pages (nothing visible opens, the game is never touched), at low priority.
rem Writes a short summary for the maintainer to my-data\logs\render-latest.txt. Add --only teams,relics to render only some pages.
cd /d "%~dp0"
start "" /low /b /wait node scripts\run-render.mjs %*
echo.
echo Done. Tell the maintainer "render done" - the summary is in my-data\logs\render-latest.txt
pause
