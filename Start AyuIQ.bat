@echo off
rem ------------------------------------------------------------
rem  AyuIQ for Vaidyagrama - one-click launcher
rem
rem  Double-click to start the software in demo mode and open it
rem  in the browser. Close this window to stop it.
rem
rem  Demo mode keeps all data in memory: no database is needed,
rem  and everything resets when the window is closed.
rem ------------------------------------------------------------
setlocal
cd /d "%~dp0"
title AyuIQ - Vaidyagrama  (close this window to stop)

rem Fixed on purpose: other apps on this laptop use the common ports.
set "PORT=4817"
set "URL=http://localhost:%PORT%/"
set "CURL=%SystemRoot%\System32\curl.exe"

echo.
echo   Starting AyuIQ for Vaidyagrama ...
echo.

rem -- Already running? Then just open the browser. -------------
if exist "%CURL%" (
  "%CURL%" -s -o nul --max-time 2 %URL% && (
    echo   AyuIQ is already running - opening %URL%
    start %URL%
    rem Wait ~3 s so the message can be read before the window closes.
    ping -n 4 127.0.0.1 >nul
    exit /b 0
  )
)

rem -- Node.js is needed to run the server. ---------------------
where node >nul 2>nul
if errorlevel 1 (
  echo   Node.js is not installed. Install the LTS version from
  echo   https://nodejs.org and then double-click this file again.
  echo.
  pause
  exit /b 1
)

rem -- First run on a new laptop: install and build. -----------
if not exist "node_modules\" (
  echo   First run: installing packages. This takes a minute or two ...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :failed
)
if not exist "dashboard\dist\index.html" (
  echo   Building the staff console ...
  call npm run build:dashboard
  if errorlevel 1 goto :failed
)

rem -- Open the browser as soon as the server answers. ----------
if exist "%CURL%" (
  start "" /b cmd /c "%CURL% -s -o nul --retry 60 --retry-delay 1 --retry-connrefused %URL% && start %URL%"
) else (
  start "" /b cmd /c "ping -n 7 127.0.0.1 >nul && start %URL%"
)

node scripts\demo.js

echo.
echo   AyuIQ has stopped.
pause
exit /b 0

:failed
echo.
echo   Setup did not finish - see the messages above.
pause
exit /b 1
