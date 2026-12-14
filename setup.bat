@echo off
cd /d "%~dp0"
python --version
if errorlevel 1 (
  echo Python was not found. Install Python first.
  pause
  exit /b 1
)
echo No packages are required for the website. Run main.py in VS Code.
exit /b 0
