@echo off
cd /d "%~dp0\.."
call npm.cmd install
if errorlevel 1 exit /b 1
echo Dependencies installed! Run utilities\start_dev.bat to launch.
