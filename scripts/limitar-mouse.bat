@echo off
REM Prende el limite del mouse: encierra el cursor en el monitor de la caja.
REM Corre oculto (sin ventana) via un .vbs, como el agente de caja. Para
REM apagarlo, corre soltar-mouse.bat.
setlocal
set "AQUI=%~dp0"
set "VBS=%TEMP%\lily-limitar-mouse.vbs"
> "%VBS%" echo CreateObject("Wscript.Shell").Run "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""%AQUI%limitar-mouse.ps1""", 0, False
cscript //nologo "%VBS%"
echo Mouse limitado al monitor de la caja. Para apagarlo: soltar-mouse.bat
