@echo off
cd /d "%~dp0"
REM Upload kode backend (folder src/) ke proyek Apps Script (clasp push).
REM Ini hanya memperbarui kode "HEAD"; URL /exec baru memakai kode ini setelah deploy.bat.
call clasp push -f
pause
