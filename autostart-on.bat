@echo off
rem Starts the price server, minimised, every time you sign in to Windows. autostart-off.bat undoes this.
set "SITE=%~dp0"
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\Game price check.lnk'); $s.TargetPath=$env:SITE+'start.bat'; $s.WorkingDirectory=$env:SITE; $s.WindowStyle=7; $s.Save()"
if errorlevel 1 (echo That didn't work.) else (echo Done. The price server will start when you sign in.)
if not "%1"=="quiet" pause
