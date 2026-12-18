@echo off
rem Sandevistan Web - publish the current files to the deployed site (GitHub Pages).
rem Edit locally with start.bat first (settings, names, order, sounds), then run this.
cd /d "%~dp0"
chcp 65001 >nul

git add -A
git diff --cached --quiet
if not errorlevel 1 (
  echo Nothing changed since the last publish.
  pause
  exit /b 0
)
git commit -m "Update %date% %time:~0,5%"
if errorlevel 1 goto fail
git push
if errorlevel 1 goto fail

echo.
echo Published. The site updates in about 1 minute (visitors see it after refreshing).
pause
exit /b 0

:fail
echo.
echo [ERROR] Publishing failed. Check the message above (internet connection, GitHub login).
pause
exit /b 1
