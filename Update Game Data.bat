@echo off
rem After a game patch (one file, 2026-10-24): rips the game (only what the app uses), imports its data and art, checks
rem every value, runs the tests and builds a new exe when the game data changed. Ends with a short report
rem (also saved as release-tauri\<version>\patch-report-<date>.txt) of what is new and what needs a manual step.
rem Optional: "Update Game Data.bat" "D:\path\to\manifest.ssra"   (if the game is installed elsewhere)
rem Rip: uses today's rip or the recorded 11202026_Rip if found; --rip "<folder>" names one, --rip-now makes a fresh rip.
rem Importers (relics, relic pictures, bosses, character play): PREVIEW only by default - they print what would be added / changed /
rem removed and save proposals to my-data\importer-preview\<date>; no build is made and meta.json is not touched while importer changes wait.
rem The preview default covers ONLY those four importers: the game tables (import_game_tables.py) and the art (update_art_from_rip.py)
rem still write into the app on a default run.
rem   "Update Game Data.bat" --only importers           just the preview of the four importers (nothing else runs)
rem   "Update Game Data.bat" --apply                    after you have read the preview: write the importer changes into the app (then tests and build)
rem   "Update Game Data.bat" --only importers --apply   write only the importer changes
rem Other option: --no-build
setlocal EnableExtensions
cd /d "%~dp0"
title Ghostly's CZN Optimizer - update game data
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where node >nul 2>nul || (echo Node.js was not found. Install it from https://nodejs.org/ & goto :fail)
if not exist "node_modules\.bin\tauri.cmd" (
  echo Installing dependencies - this can take a few minutes...
  call npm ci || goto :fail
)
node scripts\patch-update.mjs %*
if errorlevel 1 goto :fail
echo.
pause
exit /b 0

:fail
echo.
echo The update stopped. See the messages above.
pause
exit /b 1
