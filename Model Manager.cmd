@echo off
rem Opens the null model manager. Close this window to stop it; downloads continue next time.
cd /d "%~dp0"
start "" /min cmd /c "timeout /t 2 >nul & start http://127.0.0.1:5170"
node tools\model-manager\server.mjs
pause
