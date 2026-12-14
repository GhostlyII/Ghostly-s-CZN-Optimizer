@echo off
rem The old Desktop launcher: starts the last recorded full build (EXE) with separate Test data.
rem Use it for release candidates; for everyday small fixes use Dev Test.bat.
setlocal EnableExtensions
set "CZN_LAUNCHER=%~dp0scripts\launch-test.ps1"
if not exist "%CZN_LAUNCHER%" (
  echo Test launcher script is missing: "%CZN_LAUNCHER%"
  pause
  exit /b 1
)
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%CZN_LAUNCHER%"
set "CZN_LAUNCH_EXIT=%ERRORLEVEL%"
if not "%CZN_LAUNCH_EXIT%"=="0" pause
exit /b %CZN_LAUNCH_EXIT%
