# Limita el CURSOR DEL MOUSE al monitor de la caja.
#
# La caja vive en el monitor grande (pantallas.ps1 se lo da a "caja"). Esto
# encierra el puntero del mouse ahi para que no se vaya a las pantallas de
# produccion, horno y empaque. Usa ClipCursor de Windows y lo vuelve a aplicar
# cada 250 ms, porque Windows suelta el encierro al cambiar de foco, bloquear
# la sesion o cambiar la resolucion.
#
# EL TOUCH DE LAS OTRAS PANTALLAS SIGUE: ClipCursor solo encierra el puntero
# del mouse; un toque en horno/produccion/empaque es un evento de touch que
# llega igual a su ventana. (Pruebalo de todos modos: toca las otras y ve que
# responden.)
#
# Monitor: por omision el MAS GRANDE (el de la caja). Para forzar otro, pon su
# numero (1, 2, 3...) en  C:\Hojaldras Lily\mouse-monitor.txt
#
# Para APAGARLO: corre soltar-mouse.bat (crea la bandera que lo suelta y sale),
# o cierra esta ventana.

Add-Type -AssemblyName System.Windows.Forms

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Cur {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool ClipCursor(ref RECT r);
  [DllImport("user32.dll")] public static extern bool ClipCursor(IntPtr p);
}
"@

$baseDir = "C:\Hojaldras Lily"
$override = Join-Path $baseDir "mouse-monitor.txt"
$bandera  = Join-Path $baseDir "soltar-mouse.flag"
if (-not (Test-Path $baseDir)) { New-Item -ItemType Directory -Force -Path $baseDir | Out-Null }
if (Test-Path $bandera) { Remove-Item $bandera -Force -ErrorAction SilentlyContinue }

function Elegir-Monitor {
  $pantallas = [System.Windows.Forms.Screen]::AllScreens
  if (Test-Path $override) {
    $n = 0
    if ([int]::TryParse((Get-Content $override -Raw).Trim(), [ref]$n)) {
      if ($n -ge 1 -and $n -le $pantallas.Count) { return $pantallas[$n - 1] }
    }
  }
  # Por omision, el de mayor area (el grande, donde va la caja).
  return ($pantallas | Sort-Object { $_.Bounds.Width * $_.Bounds.Height } -Descending)[0]
}

$mon = Elegir-Monitor
$b = $mon.Bounds
Write-Host ("Mouse limitado al monitor de " + $b.Width + "x" + $b.Height + " en (" + $b.X + "," + $b.Y + "). Cierra esta ventana o corre soltar-mouse.bat para apagar.")

$rect = New-Object Cur+RECT
try {
  while ($true) {
    if (Test-Path $bandera) {
      Remove-Item $bandera -Force -ErrorAction SilentlyContinue
      break
    }
    # Relee por si cambio la resolucion o se reacomodaron las pantallas.
    $b = (Elegir-Monitor).Bounds
    $rect.L = $b.Left; $rect.T = $b.Top; $rect.R = $b.Right; $rect.B = $b.Bottom
    [Cur]::ClipCursor([ref]$rect) | Out-Null
    Start-Sleep -Milliseconds 250
  }
}
finally {
  # Al salir, SIEMPRE suelta el cursor: nunca dejar la PC con el mouse encerrado
  # sin el vigia corriendo.
  [Cur]::ClipCursor([IntPtr]::Zero) | Out-Null
  Write-Host "Mouse liberado."
}
