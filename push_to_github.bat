@echo off
chcp 65001 >nul
echo =======================================================
echo   DAY CAP NHAT LEN GITHUB PAGES (7090324 - PCB)
echo =======================================================
echo.
git add -A
git commit -m "Cap nhat de thi moi 01-06 va he thong cham diem chuan IPC"
echo Dang day code len GitHub (nhanh main)...
git push origin main
echo.
if %errorlevel% equ 0 (
    echo =======================================================
    echo  [THANH CONG] Website GitHub Pages se cap nhat sau 1-2 phut!
    echo =======================================================
) else (
    echo =======================================================
    echo  [LUU Y] Neu chua gan remote GitHub, chay:
    echo    git init
    echo    git remote add origin https://github.com/TEN_USER/pcb.git
    echo    git branch -M main
    echo    git push -u origin main
    echo =======================================================
)
echo.
pause
