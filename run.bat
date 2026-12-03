@echo off
chcp 65001 >nul
title 7090324 - Thiet ke mach in | He thong Cham diem Thuc hanh PCB (AI IPC)
echo ========================================================================
echo   HE THONG NOP BAI & CHAM DIEM THUC HANH PCB - HOC PHAN 7090324
echo   Truong Dai Hoc Mo - Dia Chat | Bo mon Ky thuat Dien - Dien tu
echo ========================================================================
echo.
cd /d "%~dp0"
echo Dang khoi dong server tai http://localhost:5000 ...
start "" http://localhost:5000
python app.py
pause
