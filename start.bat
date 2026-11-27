@echo off
cd /d "%~dp0"
echo Starting Light Schedule Server at http://127.0.0.1:3000 ...
start "" http://127.0.0.1:3000
node server.js
