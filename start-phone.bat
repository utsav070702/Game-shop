@echo off
rem Also lets devices on your home network open the site. Use it only on a network you trust.
echo Close the other price server window first, if one is open.
echo Windows may ask whether to allow Node.js on private networks: choose Allow.
set HOST=0.0.0.0
call "%~dp0start.bat"
