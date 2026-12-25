@echo off
cd /d "%~dp0"
echo Open http://localhost:3000 in your browser.
echo Popular and watched games are checked every 5 minutes, the others every 30, for as long as this window is open.
echo Closing the browser is fine.
:run
node --use-system-ca --env-file-if-exists=.env server.mjs
if errorlevel 2 goto end
echo The server stopped. Starting it again in 5 seconds...
ping -n 6 127.0.0.1 >nul
goto run
:end
pause
