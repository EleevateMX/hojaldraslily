@echo off
REM Apaga el limite del mouse: crea la bandera que el vigia ve para soltar el
REM cursor y salir. En un par de segundos el mouse vuelve a moverse libre por
REM todas las pantallas.
setlocal
set "BASE=C:\Hojaldras Lily"
if not exist "%BASE%" mkdir "%BASE%"
> "%BASE%\soltar-mouse.flag" echo soltar
echo Soltando el mouse... en un momento vuelve a moverse por todas las pantallas.
