@echo off
where node.exe >nul 2>nul || (echo Install Node.js 24 first. & pause & exit /b 1)
if "%~1"=="" (
  node.exe "%~dp0manage.mjs" install
  pause
) else (
  node.exe "%~dp0manage.mjs" %*
)
