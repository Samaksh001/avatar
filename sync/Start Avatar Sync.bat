@echo off
setlocal
title Avatar Sync
cd /d "%~dp0"
if exist "release\Avatar Sync\Avatar Sync.exe" (
  start "" "release\Avatar Sync\Avatar Sync.exe"
  exit /b 0
)
if not exist node_modules\.bin\electron.cmd (
  echo Getting what Avatar Sync needs. This takes a few minutes the first time...
  call npm.cmd install
  if errorlevel 1 pause & exit /b 1
)
echo Building Avatar Sync...
call npm.cmd run build
if errorlevel 1 pause & exit /b 1
call node_modules\.bin\electron.cmd .
