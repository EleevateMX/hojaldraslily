import { useEffect, useState, type ReactNode } from 'react'

/**
 * El candado de PIN de las pantallas del local.
 *
 * Lo comparten Producción, Horno y Empaque. Estaba copiado en cada app y solo
 * cambiaba el nombre de la estación; con la tercera pantalla eso ya eran tres
 * lugares donde arreglar el mismo teclado.
 *
 * Por qué hay candado y no una pantalla abierta: lo que se marca en estas
 * pantallas **mueve inventario**. Sacar del horno mete pan a las existencias
 * y entregar un encargo cobra dinero. Eso lo hace personal identificado, no
 * una pantalla anónima colgada en la pared.
 *
 * 14/12/26 — Se rehízo con la MISMA forma que la entrada de la caja
 * (`apps/pos/src/pages/Login.tsx`): tarjeta crema sobre carmín, puntos que se
 * llenan, teclado 3×4 con «C» (todo) y «⌫» (uno), y «Entrar» abajo. Antes
 * «Borrar» borraba TODO el PIN y quedaba entre el 9 y el 0, y en las tiendas
 * se veía como una columna de números porque Tailwind no leía `packages/ui`
 * (ver el `content` de cada `tailwind.config.js` de las estaciones). Quien
 * aprende a entrar en la caja ya sabe entrar en las demás.
 *
 * Diseño para pantalla táctil, de pie y con las manos ocupadas: teclas de
 * 80 px, sin campos de texto, sin menús, y el error se lee de lejos. También
 * acepta el teclado físico (números, Retroceso, Esc y Enter).
 */
export function CandadoDeEstacion({
  estacion,
  onEntrar,
  logo,
  subtitulo = 'Mete tu PIN para empezar',
}: {
  /** El nombre que se lee arriba: «Horno», «Empaque», «Producción». */
  estacion: string
  /** Devuelve el error a mostrar, o null si entró. */
  onEntrar: (pin: string) => Promise<string | null>
  /** Ruta del logotipo. Sobre carmín pleno va el negativo (CLAUDE.md §2.5). */
  logo: string
  subtitulo?: ReactNode
}) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [entrando, setEntrando] = useState(false)

  function poner(d: string) {
    if (entrando) return
    setError(null)
    setPin((p) => (p.length >= 6 ? p : p + d))
  }

  function quitarUno() {
    setError(null)
    setPin((p) => p.slice(0, -1))
  }

  function limpiar() {
    setError(null)
    setPin('')
  }

  async function entrar(valor: string) {
    if (valor.length < 4 || entrando) return
    setEntrando(true)
    setError(null)
    const fallo = await onEntrar(valor)
    setPin('')
    setError(fallo)
    setEntrando(false)
  }

  // El teclado físico hace lo mismo que el de pantalla.
  useEffect(() => {
    function alTeclear(e: KeyboardEvent) {
      if (/^[0-9]$/.test(e.key)) poner(e.key)
      else if (e.key === 'Backspace') quitarUno()
      else if (e.key === 'Escape') limpiar()
      else if (e.key === 'Enter') void entrar(pin)
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  })

  const base = 'h-20 rounded-sa font-display text-3xl transition-all active:scale-95 flex items-center justify-center'

  // De fondo, la marca y la estación en grande: a tres metros, quien llega a
  // la mesa sabe de qué pantalla se trata antes de leer nada (pidió la casa,
  // 14/12/26). En pantallas angostas se apila: marca arriba, teclado abajo.
  return (
    <div className="min-h-screen bg-sa-green-deep flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-24 px-4 py-8 lg:px-16">
      <div className="flex flex-col items-center lg:items-start text-sa-cream select-none">
        <img src={logo} alt="Hojaldras Lily" className="w-[220px] lg:w-[520px] h-auto drop-shadow-2xl" />
        <p className="font-mono text-sm lg:text-base uppercase tracking-[0.4em] text-sa-cream/60 mt-4 lg:mt-10 lg:pl-2">
          Estación
        </p>
        <p className="font-display text-6xl lg:text-[9rem] leading-none text-sa-cream">{estacion}</p>
      </div>

      <div className="bg-sa-cream-soft rounded-sa-lg shadow-sa w-full max-w-md shrink-0 p-8">
        <div className="text-center mb-6">
          <h1 className="font-display text-4xl text-sa-green-ink leading-tight">Hola</h1>
          <p className="font-body text-sa-green-ink/70 mt-1 text-lg">{subtitulo}</p>
        </div>

        <div className="flex justify-center gap-4 mb-5" aria-label={`${pin.length} números escritos`}>
          {Array.from({ length: Math.max(pin.length, 4) }).map((_, i) => (
            <div
              key={i}
              className={`w-5 h-5 rounded-full transition-all ${i < pin.length ? 'bg-sa-green' : 'bg-sa-cream-warm'}`}
            />
          ))}
        </div>

        <p
          className={`text-center font-body text-lg mb-4 min-h-[1.75rem] ${
            error ? 'text-sa-green font-semibold' : 'text-transparent'
          }`}
          role="alert"
        >
          {error ?? '·'}
        </p>

        <div className="grid grid-cols-3 gap-3 max-w-xs mx-auto">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
            <button key={n} onClick={() => poner(n)} className={`${base} bg-sa-cream hover:bg-sa-cream-warm text-sa-green-ink`}>
              {n}
            </button>
          ))}
          <button onClick={limpiar} aria-label="Borrar todo" className={`${base} bg-sa-green hover:bg-sa-green-deep text-sa-cream`}>
            C
          </button>
          <button onClick={() => poner('0')} className={`${base} bg-sa-cream hover:bg-sa-cream-warm text-sa-green-ink`}>
            0
          </button>
          <button onClick={quitarUno} aria-label="Borrar uno" className={`${base} bg-sa-cream-warm hover:bg-sa-cream text-sa-green-ink`}>
            ⌫
          </button>
        </div>

        <button
          onClick={() => void entrar(pin)}
          disabled={pin.length < 4 || entrando}
          className="block w-full max-w-xs mx-auto mt-5 bg-sa-green hover:bg-sa-green-deep disabled:opacity-40 text-sa-cream py-5 rounded-sa-lg font-display text-2xl transition-colors"
        >
          {entrando ? 'Verificando…' : 'Entrar'}
        </button>
      </div>
    </div>
  )
}
