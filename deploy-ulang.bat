@echo off
setlocal
cd /d "%~dp0"
REM ==========================================================================
REM Picu ulang publikasi GitHub Pages tanpa perubahan kode.
REM Pakai GitHub CLI (gh) jika terpasang; jika tidak, push commit kosong.
REM ==========================================================================
where gh >nul 2>nul
if not errorlevel 1 (
  gh workflow run pages.yml --ref main
  if not errorlevel 1 (
    echo Workflow Pages dipicu lewat gh.
    goto selesai
  )
  echo gh gagal, memakai commit kosong...
)
git commit --allow-empty -m "Deploy ulang GitHub Pages"
git push origin main
if errorlevel 1 (
  echo Push gagal.
  pause
  exit /b 1
)
:selesai
echo.
echo Pantau: https://github.com/operationtaboneo-stack/SPOG-order-management/actions
pause
