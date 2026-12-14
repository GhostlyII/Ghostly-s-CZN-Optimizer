@echo off
rem Launches the explicitly recorded successful build with separate Test data.
setlocal EnableExtensions
set "CZN_LAUNCHER=%USERPROFILE%\Documents\Visual Studio Code Project\Chaos Zero Nightmare Optimizer\app\scripts\launch-test.ps1"
if not exist "%CZN_LAUNCHER%" (
  echo Test launcher script is missing: "%CZN_LAUNCHER%"
  pause
  exit /b 1
)
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%CZN_LAUNCHER%"
set "CZN_LAUNCH_EXIT=%ERRORLEVEL%"
if not "%CZN_LAUNCH_EXIT%"=="0" pause
exit /b %CZN_LAUNCH_EXIT%
