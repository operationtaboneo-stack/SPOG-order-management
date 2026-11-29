@echo off
cd /d "%~dp0"
REM Deployment yang dipakai webhook Telegram dan URL Web App.
REM Selalu update deployment ini (jangan buat deployment baru, karena URL akan berubah).
set DEPLOYMENT_ID=AKfycbwTXjZxgc8ngntUvF2tVkIQNz0ZuIGUKBx2sv3iP8Y4zQVURO-v4aNWY0cg5YR3EQ78
set /p DESC=Deskripsi deploy (Enter = timestamp):
if "%DESC%"=="" set DESC=Deploy %date% %time%
call clasp push -f
if errorlevel 1 (
  echo Push gagal, deploy dibatalkan.
  pause
  exit /b 1
)
call clasp deploy -i %DEPLOYMENT_ID% --description "%DESC%"
echo.
echo URL Web App / webhook:
echo https://script.google.com/macros/s/%DEPLOYMENT_ID%/exec
echo Cek kesehatan API:
echo https://script.google.com/macros/s/%DEPLOYMENT_ID%/exec?health=1
pause
