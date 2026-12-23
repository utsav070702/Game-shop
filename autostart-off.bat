@echo off
powershell -NoProfile -Command "$f=[Environment]::GetFolderPath('Startup')+'\Game price check.lnk'; if (Test-Path $f) { Remove-Item $f }"
echo Done. The price server no longer starts by itself.
if not "%1"=="quiet" pause
