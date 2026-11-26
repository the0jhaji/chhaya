@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo CHHAYA: Install Node.js 20 or newer and add it to PATH.& exit /b 1)
node scripts\chhaya.mjs install-frontend
exit /b %errorlevel%
