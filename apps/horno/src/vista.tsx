import type { ReactNode } from 'react'
import {
  diasHasta,
  horaEn12h,
  minutosDeHora,
  type OrdenDeProduccion,
  type ItemDeProduccion,
} from '@lily/supabase'
import { urlDeFoto } from '@lily/utils'

/**
 * La pantalla del Horno, rediseñada (videos de la casa, 15/12).
 *
 * La **H** del camino C → P → H → E dejó de MARCAR. La casa pidió (15/12) que
 * el Horno ya no ponga «metí / ya salió»: ahora el inventario sube cuando
 * PRODUCCIÓN marca (un molde armado ya es pan), así que esta pantalla queda
 * **solo de vista** —qué se está haciendo y para cuándo— y se actualiza sola
 * cuando Producción marca.
 *
 * Vive aparte de `App.tsx` por la misma razón que Producción y Empaque: `App`
 * abre Supabase al cargarse, y esto se tiene que poder mirar con datos de
 * mentira (`mirar/horno.html`).
 */

/** Cómo se lee el tamaño de un renglón: Grande (48) / Chica (24) / Por pieza. */
export function tamanoDelItem(item: ItemDeProduccion): string {
  if (item.unidad === 'pieza') return 'Por pieza'
  return item.molde === 24 ? 'Chica · 24' : 'Grande · 48'
}

export interface Renglon {
  orden: OrdenDeProduccion
  item: ItemDeProduccion
}

/**
 * Lo que se está haciendo ahora: renglones de hoy que Producción todavía no
 * termina (van menos de lo pedido). Es lo que el horno «tiene» en camino.
 * Ordenado por lo que se pasó de su hora primero, luego por hora.
 */
export function loQueSeHace(ordenes: OrdenDeProduccion[], ahora = new Date()): Renglon[] {
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
  const lista: Renglon[] = []
  for (const o of ordenes) {
    if (o.estado === 'cancelada' || diasHasta(o.fecha, ahora) > 0) continue
    for (const item of o.items) {
      if (item.unidad !== 'molde' && item.unidad !== 'pieza') continue
      if (item.armados >= item.moldes) continue
      lista.push({ orden: o, item })
    }
  }
  const rango = (r: Renglon): [number, number] => {
    const min = minutosDeHora(r.orden.hora_objetivo)
    const tarde = min !== null && ahoraMin > min
    return [tarde ? 0 : 1, min ?? 9999]
  }
  return lista
    .map((r) => ({ r, k: rango(r) }))
    .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.r.item.sabor.localeCompare(b.r.item.sabor, 'es'))
    .map((x) => x.r)
}

/** Lo que ya quedó listo hoy (Producción lo terminó): para la repisa de abajo. */
export function listoDeHoy(ordenes: OrdenDeProduccion[], ahora = new Date()): Renglon[] {
  const lista: Renglon[] = []
  for (const o of ordenes) {
    if (o.estado === 'cancelada' || diasHasta(o.fecha, ahora) !== 0) continue
    for (const item of o.items) {
      if ((item.unidad === 'molde' || item.unidad === 'pieza') && item.moldes > 0 && item.armados >= item.moldes) {
        lista.push({ orden: o, item })
      }
    }
  }
  return lista
}

/** «en 20 min», «en 1 h 5 min», «ya mero», o «se pasó». */
function enCuanto(min: number | null, ahoraMin: number): { texto: string; tarde: boolean } {
  if (min === null) return { texto: '', tarde: false }
  const d = min - ahoraMin
  if (d < 0) return { texto: 'se pasó', tarde: true }
  if (d === 0) return { texto: 'ya mero', tarde: false }
  if (d < 60) return { texto: `en ${d} min`, tarde: false }
  const h = Math.floor(d / 60)
  const m = d % 60
  return { texto: m ? `en ${h} h ${m} min` : `en ${h} h`, tarde: false }
}

/** Una tanda que se está haciendo: solo para ver, sin botones. */
export function TarjetaHorno({ renglon, ahora }: { renglon: Renglon; ahora: Date }) {
  const { orden, item } = renglon
  const foto = urlDeFoto(item.imagen_url, import.meta.env.BASE_URL)
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
  const min = minutosDeHora(orden.hora_objetivo)
  const cuando = enCuanto(min, ahoraMin)
  const unidad = item.unidad === 'pieza' ? 'pieza' : 'molde'

  return (
    <div
      className={[
        'rounded-sa-lg border-2 p-4',
        cuando.tarde ? 'border-sa-green bg-sa-green/10' : 'border-sa-banana bg-sa-banana/10',
      ].join(' ')}
    >
      <div className="flex items-start gap-3">
        {foto && <img src={foto} alt="" className="w-14 h-14 object-contain shrink-0" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="font-display text-3xl leading-none text-sa-green-ink">{item.sabor}</p>
            <span
              className={[
                'font-display text-lg rounded-full px-3 py-0.5',
                item.unidad === 'pieza' ? 'bg-sa-banana/25 text-[#8a5a22]' : item.molde === 24 ? 'bg-sa-mint/20 text-sa-green-deep' : 'bg-sa-green/12 text-sa-green-deep',
              ].join(' ')}
            >
              {tamanoDelItem(item)}
            </span>
          </div>
          <p className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/50 mt-1">#{orden.folio}</p>
        </div>
        <p className="text-right shrink-0">
          <span className="font-display text-4xl leading-none tabular-nums text-sa-green-ink">{item.armados}</span>
          <span className="font-display text-xl text-sa-green-ink/45"> de {item.moldes}</span>
          <span className="block font-body text-sm text-sa-green-ink/55">{unidad}s</span>
        </p>
      </div>

      {/* El reloj es lo que se mira de lejos: para cuándo tiene que estar. */}
      {orden.hora_objetivo && (
        <p className={['font-display mt-3 leading-none', cuando.tarde ? 'text-sa-green text-4xl' : 'text-sa-green-ink text-4xl'].join(' ')}>
          {cuando.tarde ? 'Se pasó de las ' : 'Para las '}
          {horaEn12h(orden.hora_objetivo)}
          {cuando.texto && !cuando.tarde && <span className="text-2xl text-sa-green-ink/55"> · {cuando.texto}</span>}
        </p>
      )}
    </div>
  )
}

/** El monitor del horno: lo que se hace arriba, lo ya listo en una repisa abajo. */
export function Monitor({ ordenes, ahora = new Date() }: { ordenes: OrdenDeProduccion[]; ahora?: Date }) {
  const haciendo = loQueSeHace(ordenes, ahora)
  const listo = listoDeHoy(ordenes, ahora)

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      {haciendo.length === 0 ? (
        <div className="text-center py-20">
          <p className="font-display text-4xl text-sa-green-ink/70">Nada en camino</p>
          <p className="font-body text-xl text-sa-green-ink/50 mt-2">
            Cuando Producción empiece a armar, aparece aquí con su hora.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {haciendo.map(({ orden, item }) => (
            <TarjetaHorno key={item.id} renglon={{ orden, item }} ahora={ahora} />
          ))}
        </div>
      )}

      {listo.length > 0 && (
        <div className="mt-6 border-t border-sa-green-ink/10 pt-4">
          <p className="font-display text-lg text-sa-green-ink mb-2">Ya listo hoy</p>
          <div className="flex flex-wrap gap-2">
            {listo.map(({ orden, item }) => (
              <span key={item.id} className="rounded-full border-2 border-sa-mint/40 bg-sa-mint/10 px-3 py-1 font-body text-base text-sa-green-ink">
                <b className="font-display">{item.moldes}</b> {item.sabor}
                <span className="text-sa-green-ink/45"> · {tamanoDelItem(item)} · #{orden.folio}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** La cabecera y el marco. Aparte para poder mirarla con datos de mentira. */
export function Pantalla({
  empleado,
  ahora,
  haciendo,
  error,
  onSalir,
  children,
}: {
  empleado: { nombre: string }
  ahora: Date
  /** Cuántas tandas se están haciendo, para el titular. */
  haciendo: number
  error: string | null
  onSalir: () => void
  children: ReactNode
}) {
  const reloj = ahora.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })
  return (
    <div className="h-dvh flex flex-col bg-sa-cream-paper text-sa-green-ink">
      <header className="shrink-0 bg-sa-green text-sa-cream px-4 md:px-6 py-4 flex items-center gap-x-5">
        <img src={`${import.meta.env.BASE_URL}logo-negativo.png`} alt="Hojaldras Lily" className="h-11 md:h-14 w-auto shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-sa-banana">Horno</p>
          <h1 className="font-display text-2xl md:text-4xl leading-none mt-0.5">
            {haciendo > 0 ? `${haciendo} en camino` : 'Nada en camino'}
          </h1>
        </div>
        <div className="text-right">
          <p className="font-mono text-[11px] uppercase tracking-wide text-sa-cream/60">Ahora</p>
          <p className="font-display text-2xl md:text-3xl leading-none tabular-nums">{reloj}</p>
        </div>
        <button
          onClick={onSalir}
          className="shrink-0 font-mono text-xs uppercase tracking-wide bg-sa-cream/10 hover:bg-sa-cream/20 rounded-full px-4 py-2 transition-colors"
        >
          {empleado.nombre} · Salir
        </button>
      </header>

      {error && (
        <p className="mx-4 md:mx-6 mt-3 font-body text-base bg-sa-strawberry/15 border-l-4 border-sa-strawberry rounded-sa px-4 py-3">{error}</p>
      )}

      <main className="flex-1 min-h-0 px-4 md:px-6 py-4">{children}</main>
    </div>
  )
}
