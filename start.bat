@echo off
rem Sandevistan Web - local server (camera access needs localhost)
cd /d "%~dp0"

rem Prefer the "py" launcher: plain "python" may be the Microsoft Store shortcut that does nothing.
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY (
  for /f "delims=" %%P in ('where python 2^>nul ^| findstr /v /i "WindowsApps"') do if not defined PY set "PY="%%P""
)
if not defined PY (
  echo [ERROR] Python not found. Install Python from https://www.python.org/ and try again.
  pause
  exit /b 1
)

echo Starting server: http://localhost:8765  (close this window to stop)
rem open the browser 2 seconds later, after the server is listening
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8765"
%PY% server.py 8765
echo.
echo [ERROR] The server stopped. If port 8765 is in use, close the other window and try again.
pause
