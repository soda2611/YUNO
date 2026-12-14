@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
if %ERRORLEVEL% neq 0 (
  echo.
  echo [YUNO] Setup failed with code %ERRORLEVEL%.
  pause
  exit /b %ERRORLEVEL%
)
pause
