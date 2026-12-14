@echo off
rem Quick test of the current source code, without a full build.
rem Runs the app in dev mode with the same separate Test data as the Desktop Test launcher
rem (Documents\Ghostlys CZN Optimizer (Test)\CZN-Optimizer-Data), so your real data is never touched
rem and test data is kept between runs. Screen changes reload live while it is open.
rem The first start compiles the Rust side once (a few minutes); later starts are quick.
setlocal EnableExtensions
cd /d "%~dp0"
set "CZN_TEST_FOLDER=%USERPROFILE%\Documents\Ghostlys CZN Optimizer (Test)"
set "CZNO_USER_DATA_DIR=%CZN_TEST_FOLDER%\CZN-Optimizer-Data"
if not exist "%CZNO_USER_DATA_DIR%" (
  if exist "%USERPROFILE%\Documents\Ghostlys CZN Optimizer\CZN-Optimizer-Data" (
    echo First test run: copying your data as the starting test data...
    robocopy "%USERPROFILE%\Documents\Ghostlys CZN Optimizer\CZN-Optimizer-Data" "%CZNO_USER_DATA_DIR%" /E /NFL /NDL /NJH /NJS >nul
  ) else (
    mkdir "%CZNO_USER_DATA_DIR%"
  )
)
echo Starting the dev version with Test data. Close the app window to stop.
call npx tauri dev --config src-tauri/tauri.dev.conf.json
pause
