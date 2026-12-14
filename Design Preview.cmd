@echo off
rem Opens the null design preview. Close this window to stop it.
cd /d "%~dp0apps\desktop"
if not exist node_modules call npm install
start "" /min cmd /c "timeout /t 3 >nul & start http://127.0.0.1:5180"
call npm run dev
pause
