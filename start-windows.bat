@echo off
rem Windows: double-click. Runs the quiz on this laptop for phones on the same Wi-Fi or hotspot.
cd /d "%~dp0"
where py >nul 2>nul && (py -3 server.py --lan) || (python server.py --lan)
pause
