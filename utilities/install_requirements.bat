@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0\.."
echo === Clock Studio: Virtual Environment Setup ===

if not exist ".venv\Scripts\python.exe" (
    echo Creating .venv...
    python -m venv .venv
    if errorlevel 1 (
        echo ERROR: Failed to create virtual environment. Ensure Python 3.11+ is on PATH.
        exit /b 1
    )
) else (
    echo .venv already exists.
)

echo Upgrading pip...
".venv\Scripts\python.exe" -m pip install --upgrade pip

echo Installing requirements-dev.txt...
".venv\Scripts\python.exe" -m pip install -r requirements-dev.txt
if errorlevel 1 (
    echo ERROR: Failed to install dependencies.
    exit /b 1
)

echo.
echo Setup complete! Run the app with:
echo   .venv\Scripts\python.exe main.py
endlocal
