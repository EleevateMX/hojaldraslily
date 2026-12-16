# Que la PC abra las pantallas sola al encender

Objetivo: prender la computadora de la tienda y que **se abran solas** las apps
de Hojaldras Lily, cada una en su monitor, en pantalla completa y sin que nadie
teclee nada.

## Qué hace

Al encender la PC, Windows corre el acceso directo del **Arranque** →
`abrir-hojaldraslily.bat` → `pantallas.ps1`, que:

- Espera a que haya internet (para no quedarse en el dinosaurio de Chrome).
- Abre cada app desde la vitrina de GitHub Pages, en pantalla completa:
  - **Producción** → el monitor más grande (24'')
  - **Empaque** → el de en medio (la Sonic View de 22'')
  - **Caja** → el touch más chico (14'')
  - **Horno** → comparte el de Producción si no tiene monitor propio.
- Bloquea el **zoom** por pellizco (para que no se amplíe con las manos en la masa).
- Se **auto-actualiza** (`pantallas.ps1`) desde `main` en cada arranque.

## Cómo se instala (una sola vez por PC)

1. En la PC de la tienda, abre **Admin → Descargas**.
2. Baja y corre **`instalar-todo.bat`**. Pide permiso de administrador **una vez**.
3. Listo: baja los scripts más recientes, deja el acceso directo en el Arranque
   de Windows y abre todo en el momento.

Desde ahí, **cada vez que se prenda la PC, se abre solo**.

> Si ya se había instalado antes (con los dominios viejos que no servían),
> **vuelve a correr `instalar-todo.bat`** una vez para tomar las URLs nuevas; si
> no, al encender tardaría ~2 minutos "buscando internet" antes de abrir.

### Alternativa sin Admin → Descargas (PowerShell)

Abrir **PowerShell como administrador** y pegar:

```powershell
New-Item -ItemType Directory -Force 'C:\Hojaldras Lily' | Out-Null
Invoke-WebRequest 'https://raw.githubusercontent.com/EleevateMX/hojaldraslily/main/scripts/instalar-todo.bat' -OutFile 'C:\Hojaldras Lily\instalar-todo.bat'
Start-Process 'C:\Hojaldras Lily\instalar-todo.bat'
```

## Si una pantalla quedó en el monitor equivocado

El reparto es por tamaño de monitor. Si dos monitores tienen la misma resolución
y el automático se equivoca, se corrige **sin tocar código**, con un archivo de
texto. Crea/edita `C:\Hojaldras Lily\pantallas.txt` con el número de monitor
(de izquierda a derecha; 1 = el de más a la izquierda):

```
caja=1
produccion=2
horno=3
empaque=4
```

El log de cada arranque, `C:\Hojaldras Lily\ultimo-arranque.log`, imprime el
**tamaño de cada monitor y qué número le tocó**, para saber cuál es cuál.

## Las apps

Se sirven desde GitHub Pages (los dominios propios aún no están en Cloudflare):

- Caja: <https://eleevatemx.github.io/hojaldraslily/app/pos/>
- Admin: <https://eleevatemx.github.io/hojaldraslily/app/admin/>
- Producción / Horno / Empaque: `.../app/produccion/`, `.../app/horno/`, `.../app/empaque/`

El día que se contraten los dominios, se cambia la línea `$SITIO` de
`scripts/pantallas.ps1` (y las URLs de los `.bat`) y vuelve a quedar en
`caja.hojaldraslily.com`, etc.
