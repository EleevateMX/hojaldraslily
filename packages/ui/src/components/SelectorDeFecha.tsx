/**
 * La FECHA de entrega como la escoge quien está en el mostrador con el dedo:
 * un calendario propio con **días grandes**, no el `<input type="date">` del
 * navegador.
 *
 * Lo pidió la casa. El calendarito nativo de Windows es diminuto en una
 * pantalla táctil —los días son más chicos que la yema— y además se ve
 * distinto en cada aparato. Este es la misma idea que `SelectorDeHora`:
 * una sola forma, igual en todos, pensada para el dedo. Guarda `YYYY-MM-DD`,
 * que es lo que la cola de encargos y la base ya entienden.
 *
 * Atajos arriba (Hoy / Mañana / Pasado) porque casi todo encargo es para esta
 * semana: así no hay que navegar el calendario para lo de siempre.
 */
import { useState } from 'react'

export interface SelectorDeFechaProps {
  /** `YYYY-MM-DD`, o vacío para «sin fecha». */
  value: string
  onChange: (fecha: string) => void
  /** Clases del botón que abre el calendario (para que iguale a los demás campos). */
  className?: string
  /** Texto cuando no hay fecha. */
  placeholder?: string
  'aria-label'?: string
  disabled?: boolean
}

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

/** Hoy en Mérida como `YYYY-MM-DD` (en-CA da justo ese formato). */
function hoyISO(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Merida' })
}

/** `YYYY-MM-DD` + N días, sin que el huso mueva el día (se ancla a mediodía). */
function masDias(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('en-CA')
}

/** Lunes = 0 … Domingo = 6 (getDay da Domingo = 0). */
function columnaDe(d: Date): number {
  return (d.getDay() + 6) % 7
}

function etiquetaLarga(iso: string): string {
  const d = new Date(iso + 'T12:00:00')
  const hoy = hoyISO()
  if (iso === hoy) return 'Hoy'
  if (iso === masDias(hoy, 1)) return 'Mañana'
  const dia = DIAS[columnaDe(d)]
  return `${dia} ${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`
}

export function SelectorDeFecha({
  value,
  onChange,
  className,
  placeholder = 'Elegir fecha',
  disabled,
  ...resto
}: SelectorDeFechaProps) {
  const hoy = hoyISO()
  const base = value || hoy
  // El mes que se está viendo (año y mes de la fecha elegida, o de hoy).
  const [verMes, setVerMes] = useState(() => {
    const d = new Date(base + 'T12:00:00')
    return { a: d.getFullYear(), m: d.getMonth() }
  })
  const [abierto, setAbierto] = useState(false)

  const primero = new Date(verMes.a, verMes.m, 1)
  const diasEnMes = new Date(verMes.a, verMes.m + 1, 0).getDate()
  const huecos = columnaDe(primero)
  const celdas: (string | null)[] = []
  for (let i = 0; i < huecos; i++) celdas.push(null)
  for (let d = 1; d <= diasEnMes; d++) {
    const iso = `${verMes.a}-${String(verMes.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    celdas.push(iso)
  }

  function elegir(iso: string) {
    onChange(iso)
    setAbierto(false)
  }
  function moverMes(delta: number) {
    setVerMes((v) => {
      const d = new Date(v.a, v.m + delta, 1)
      return { a: d.getFullYear(), m: d.getMonth() }
    })
  }

  const atajos: [string, string][] = [
    ['Hoy', hoy],
    ['Mañana', masDias(hoy, 1)],
    ['Pasado', masDias(hoy, 2)],
  ]

  return (
    <div className="relative">
      <button
        type="button"
        className={className}
        disabled={disabled}
        aria-label={resto['aria-label'] ?? 'Fecha de entrega'}
        onClick={() => setAbierto((v) => !v)}
      >
        <span className={value ? 'text-sa-green-ink' : 'text-sa-green-ink/45'}>
          {value ? etiquetaLarga(value) : placeholder}
        </span>
      </button>

      {abierto && (
        // Modal centrado (no un desplegable): en un campo de la columna
        // derecha un panel anclado se sale de la pantalla. Centrado nunca se
        // corta y en táctil es más cómodo.
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-sa-green-ink/30 p-4"
          onClick={() => setAbierto(false)}
        >
          <div
            className="w-[min(94vw,360px)] rounded-sa border border-sa-green-ink/15 bg-white p-4 shadow-xl"
            role="dialog"
            onClick={(ev) => ev.stopPropagation()}
          >
            {/* Atajos de la semana */}
            <div className="mb-3 grid grid-cols-3 gap-2">
              {atajos.map(([txt, iso]) => (
                <button
                  key={txt}
                  type="button"
                  onClick={() => elegir(iso)}
                  className={`rounded-sa py-2 text-sm font-body ${
                    value === iso
                      ? 'bg-sa-green text-sa-cream'
                      : 'bg-sa-green-ink/8 text-sa-green-ink'
                  }`}
                >
                  {txt}
                </button>
              ))}
            </div>

            {/* Mes con flechas grandes */}
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                aria-label="Mes anterior"
                onClick={() => moverMes(-1)}
                className="h-10 w-10 rounded-sa text-xl text-sa-green-ink hover:bg-sa-green-ink/8"
              >
                ‹
              </button>
              <span className="font-display text-base capitalize text-sa-green-ink">
                {MESES[verMes.m]} {verMes.a}
              </span>
              <button
                type="button"
                aria-label="Mes siguiente"
                onClick={() => moverMes(1)}
                className="h-10 w-10 rounded-sa text-xl text-sa-green-ink hover:bg-sa-green-ink/8"
              >
                ›
              </button>
            </div>

            {/* Días de la semana */}
            <div className="grid grid-cols-7 text-center">
              {DIAS.map((d) => (
                <span key={d} className="pb-1 font-mono text-[10px] uppercase text-sa-green-ink/45">
                  {d[0]}
                </span>
              ))}
            </div>

            {/* La cuadrícula: días GRANDES para el dedo. */}
            <div className="grid grid-cols-7 gap-1">
              {celdas.map((iso, i) =>
                iso === null ? (
                  <span key={`h${i}`} />
                ) : (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => elegir(iso)}
                    className={`h-11 rounded-sa text-base font-body ${
                      iso === value
                        ? 'bg-sa-green text-sa-cream font-semibold'
                        : iso === hoy
                          ? 'text-sa-green-deep ring-1 ring-sa-green-deep/40'
                          : 'text-sa-green-ink hover:bg-sa-green-ink/8'
                    }`}
                  >
                    {Number(iso.slice(8))}
                  </button>
                ),
              )}
            </div>

            {/* Quitar la fecha (encargo «paso más tarde»). */}
            <button
              type="button"
              onClick={() => elegir('')}
              className="mt-2 w-full rounded-sa py-2 text-sm font-body text-sa-green-ink/60 hover:bg-sa-green-ink/8"
            >
              Sin fecha
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
