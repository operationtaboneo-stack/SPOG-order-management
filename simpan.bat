@echo off
setlocal
cd /d "%~dp0"
REM ==========================================================================
REM Simpan perubahan ke GitHub (git add + commit + push ke main).
REM Setiap push ke main otomatis mempublikasikan frontend ke GitHub Pages.
REM Backend Apps Script TIDAK ikut ter-deploy: pakai push.bat / deploy.bat.
REM ==========================================================================
git status --short
echo.
set "MSG="
set /p MSG=Pesan commit (Enter = otomatis): 
if "%MSG%"=="" set "MSG=Update %date% %time%"
git add -A
git commit -m "%MSG%"
if errorlevel 1 echo (Tidak ada perubahan baru untuk di-commit.)
git push -u origin main
if errorlevel 1 (
  echo.
  echo Push gagal. Periksa koneksi / login GitHub, lalu coba lagi.
  pause
  exit /b 1
)
echo.
echo Selesai. Frontend terbit otomatis dalam 1-2 menit:
echo https://operationtaboneo-stack.github.io/SPOG-order-management/
echo Status build: https://github.com/operationtaboneo-stack/SPOG-order-management/actions
pause
