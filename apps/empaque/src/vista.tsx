import type { ReactNode } from 'react'
import {
  diasHasta,
  horaEn12h,
  minutosDeHora,
  partirNombreDeVenta,
  loQueHayQueEmpacar,
  TEMPRANO_HASTA_MIN,
  type Encargo,
  type OrdenDeProduccion,
  type AvanceDeSabor,
  avanceDeProduccion,
} from '@lily/supabase'

/**
 * Lo que se PINTA en la mesa de empaque: el tablero por horas.
 *
 * Vive aparte de `App.tsx` por la misma razón que la vista de Producción:
 * `App` abre el cliente de Supabase al cargarse, y esto se tiene que poder
 * mirar con datos de mentira (`mirar/empaque.html`) antes de llevarlo a la
 * tienda.
 *
 * 14/12/26 — La casa pidió que Empaque «se entienda por horas y cambie
 * conforme ya estén listos». Antes era una sola columna de tarjetas grandes:
 * en el monitor horizontal de la mesa sobraba media pantalla y había que
 * bajar para saber qué salía a las 2. Ahora cada hora de entrega es una
 * columna, de izquierda a derecha como corre el día, y cada encargo pasa por
 * tres estados que se distinguen de lejos:
 *
 * - **Esperando pan** (borde punteado): algún sabor del encargo todavía no
 *   sale del horno hoy. Se puede empacar igual —el aviso es una pista, no un
 *   candado—, pero el botón va en segundo plano.
 * - **Ya hay pan** (borde naranja): es trabajo para ahora mismo.
 * - **Empacado** (verde y chico): ya no es trabajo, es un nombre que se busca
 *   cuando llega el cliente.
 */

/** Sin acentos ni mayúsculas: «Jamón y Queso» y «jamon y queso» son el mismo pan. */
function llave(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Un sabor de un encargo cuyo pan todavía no sale, y en qué va. */
export interface PanQueViene {
  sabor: string
  /** «en producción · van 2 de 4 moldes», «en el horno», «todavía no empiezan». */
  texto: string
}

/**
 * Qué pan de este encargo todavía no sale del horno, y **cómo va**.
 *
 * Lo pidió la casa: que lo que producción marca («+ Hice 1 molde») lo vea
 * empaque. Así la tarjeta no dice solo «falta Fiesta», dice «Fiesta: en
 * producción, van 2 de 4» o «en el horno», que es lo que decide si conviene
 * esperar o empacar lo demás.
 *
 * Es una aproximación y se dice como tal: un renglón de producción guarda el
 * sabor en texto, no el producto, así que se compara por nombre. Lo que no
 * está en ninguna orden de hoy (un refresco, lo que ya había en vitrina) no
 * se marca: no hay de dónde saber que falta, y avisar de más enseña a ignorar
 * el aviso.
 */
export function panQueViene(e: Encargo, avance: AvanceDeSabor[]): PanQueViene[] {
  const por = new Map(avance.map((a) => [llave(a.sabor), a]))
  const vienen: PanQueViene[] = []
  for (const i of e.items) {
    const { sabor } = partirNombreDeVenta(i.producto)
    const a = por.get(llave(sabor)) ?? por.get(llave(i.producto))
    if (!a || a.horneados > 0 || vienen.some((v) => v.sabor === sabor)) continue
    const u = a.unidad === 'pieza' ? 'pieza' : 'molde'
    vienen.push({
      sabor,
      texto:
        a.enHorno > 0
          ? 'ya está en el horno'
          : a.armados > 0
            ? `en producción · van ${a.armados} de ${a.moldes} ${u}${a.moldes === 1 ? '' : 's'}`
            : 'producción todavía no empieza',
    })
  }
  return vienen
}
export type TipoDeColumna = 'atrasado' | 'hora' | 'sin-hora' | 'manana' | 'despues'

export interface Columna {
  clave: string
  tipo: TipoDeColumna
  /** La hora en punto del bloque, en minutos. Solo en `hora`. */
  minutos: number | null
  /** «12:00», «Se pasó», «Mañana». */
  titulo: string
  /** «p.m.», «antes de las 10:30». */
  sufijo: string
  encargos: Encargo[]
}

/** Hora de entrega de un encargo; sin hora legible va al final de su bloque. */
function minutosDe(e: Encargo): number {
  return minutosDeHora(e.hora_entrega) ?? 24 * 60
}

function porHora(a: Encargo, b: Encargo): number {
  const fa = a.fecha_entrega ?? ''
  const fb = b.fecha_entrega ?? ''
  if (fa !== fb) return fa < fb ? -1 : 1
  const d = minutosDe(a) - minutosDe(b)
  if (d !== 0) return d
  return a.created_at < b.created_at ? -1 : 1
}

/**
 * Los encargos repartidos en columnas, en el orden en que corre el día.
 *
 * - **Se pasó**: lo de días anteriores. Va primero porque lleva esperando.
 * - **Una columna por hora en punto** de hoy (las 10:00 y las 10:30 son el
 *   mismo viaje al mostrador, igual que en `encargosPorHora`).
 * - **Sin hora**: hoy, pero con una hora que no se entiende. No se le inventa.
 * - **Mañana**: lo que se recoge mañana antes de las 10:30, que la casa empaca
 *   la tarde anterior.
 * - **Más adelante**: lo demás. No es trabajo de hoy, pero se ve para que
 *   nadie se sorprenda.
 *
 * Los empacados se quedan en SU columna (abajo): así la columna dice «2 de 3
 * listos» y se ve qué hora ya quedó cerrada.
 */
export function columnasDeEmpaque(encargos: Encargo[], hoy = new Date()): Columna[] {
  const atrasados: Encargo[] = []
  const horas = new Map<number, Encargo[]>()
  const sinHora: Encargo[] = []
  const manana: Encargo[] = []
  const despues: Encargo[] = []

  for (const e of encargos) {
    const dias = e.fecha_entrega ? diasHasta(e.fecha_entrega, hoy) : 0
    const min = minutosDeHora(e.hora_entrega)
    if (dias < 0) atrasados.push(e)
    else if (dias === 0) {
      if (min === null) sinHora.push(e)
      else {
        const k = Math.floor(min / 60) * 60
        horas.set(k, [...(horas.get(k) ?? []), e])
      }
    } else if (dias === 1 && min !== null && min <= TEMPRANO_HASTA_MIN) manana.push(e)
    else despues.push(e)
  }

  const cols: Columna[] = []
  if (atrasados.length)
    cols.push({ clave: 'atrasado', tipo: 'atrasado', minutos: null, titulo: 'Se pasó', sufijo: 'de días antes', encargos: atrasados })
  for (const [m, lista] of [...horas.entries()].sort(([a], [b]) => a - b)) {
    const [hora, ...resto] = horaEn12h(`${Math.floor(m / 60)}:00`).split(' ')
    cols.push({ clave: `h${m}`, tipo: 'hora', minutos: m, titulo: hora, sufijo: resto.join(' '), encargos: lista })
  }
  if (sinHora.length)
    cols.push({ clave: 'sin-hora', tipo: 'sin-hora', minutos: null, titulo: 'Sin hora', sufijo: 'hoy', encargos: sinHora })
  if (manana.length)
    cols.push({ clave: 'manana', tipo: 'manana', minutos: null, titulo: 'Mañana', sufijo: 'antes 10:30', encargos: manana })
  if (despues.length)
    cols.push({ clave: 'despues', tipo: 'despues', minutos: null, titulo: 'Más adelante', sufijo: 'otros días', encargos: despues })

  for (const c of cols) c.encargos.sort(porHora)
  return cols
}

/** Las columnas que son trabajo de HOY: lo que cuenta en «listos hoy». */
export function esDeHoy(c: Columna): boolean {
  return c.tipo !== 'despues'
}

/** «en 20 min», «en 1 h 5 min», o null si ya pasó. */
function enCuanto(minutos: number, ahoraMin: number): string | null {
  const d = minutos - ahoraMin
  if (d <= 0) return null
  if (d < 60) return `en ${d} min`
  const h = Math.floor(d / 60)
  const m = d % 60
  return m ? `en ${h} h ${m} min` : `en ${h} h`
}

/**
 * Lo que la tarjeta tiene que decir de la hora, y solo si la columna no lo
 * dice ya: en la de las 10 no se repite «10:00», pero sí «10:30»; en
 * «Se pasó» y «Más adelante» va el día, que es justo lo que no se sabe.
 */
function cuandoEnTarjeta(e: Encargo, tipo: TipoDeColumna): string {
  const h = horaEn12h(e.hora_entrega)
  if (tipo === 'hora') return (minutosDeHora(e.hora_entrega) ?? 0) % 60 !== 0 ? h : ''
  if (tipo === 'manana' || tipo === 'sin-hora') return h
  if (!e.fecha_entrega) return h
  const dia = new Date(e.fecha_entrega + 'T12:00:00').toLocaleDateString('es-MX', {
    weekday: 'short',
    day: 'numeric',
  })
  return h ? `${dia} ${h}` : dia
}

function Renglones({ e }: { e: Encargo }) {
  return (
    <ul className="mt-2 space-y-0.5">
      {e.items.map((i) => {
        const { sabor, medida } = partirNombreDeVenta(i.producto)
        return (
          <li key={i.id} className="flex items-baseline gap-2 font-body text-lg leading-snug">
            <span className="font-display text-xl w-8 shrink-0 tabular-nums">{i.cantidad}</span>
            <span className="min-w-0">
              {sabor}
              {medida && <span className="text-sa-green-ink/50"> · {medida}</span>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Un encargo que todavía es trabajo: «ya hay pan» o «esperando pan». */
function PorEmpacar({
  e,
  falta,
  cuando,
  ocupado,
  onEmpacar,
}: {
  e: Encargo
  falta: PanQueViene[]
  /** Cuándo pasan, si la columna no lo dice ya (10:30 en la de las 10, o el día). */
  cuando: string
  ocupado: boolean
  onEmpacar: () => void
}) {
  const esperando = falta.length > 0
  return (
    <article
      className={[
        'rounded-sa-lg p-4 border-2',
        esperando
          ? 'bg-sa-cream-soft border-dashed border-sa-green-ink/25'
          : 'bg-white border-sa-banana border-l-8',
      ].join(' ')}
    >
      {/* El nombre con todo el ancho: es lo que se escribe en la caja. */}
      <p className="font-display text-2xl leading-tight text-sa-green-ink break-words">{e.cliente}</p>
      <p className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/45 mt-0.5">
        {cuando ? `${cuando} · ` : ''}
        {e.folio != null ? `#${e.folio}` : 'sin folio'}
      </p>
      <Renglones e={e} />
      {/* VA DE VIAJE cambia cómo se arma la caja: se grita antes de empacar. */}
      {e.para_viaje && (
        <p className="inline-block mt-2 font-display text-base text-sa-cream bg-sa-green-deep rounded-full px-3 py-0.5">
          Va de viaje · sellado, sin glass
        </p>
      )}
      {e.nota && (
        <p className="font-body text-sm text-sa-green-ink/75 mt-2 bg-sa-cream-warm/60 rounded-sa px-3 py-1.5">{e.nota}</p>
      )}
      {esperando && (
        <div className="mt-3 space-y-1">
          {falta.map((v) => (
            <p key={v.sabor} className="flex items-start gap-2 font-body text-sm bg-sa-cream-warm text-sa-green-ink rounded-sa px-3 py-1.5">
              <span aria-hidden>⏳</span>
              <span>
                <b>{v.sabor}:</b> {v.texto}
              </span>
            </p>
          ))}
        </div>
      )}
      <button
        onClick={onEmpacar}
        disabled={ocupado}
        className={[
          'block w-full mt-3 rounded-sa-lg font-display active:scale-[0.98] transition-all disabled:opacity-50',
          esperando
            ? 'border-2 border-sa-blueberry/50 text-sa-blueberry text-lg py-2.5'
            : 'bg-sa-blueberry hover:brightness-110 text-sa-cream text-xl py-3.5',
        ].join(' ')}
      >
        {ocupado ? 'Guardando…' : 'Ya está empacado'}
      </button>
    </article>
  )
}

/**
 * Un encargo de otro día: solo quién, cuándo y cuánto. No es trabajo de hoy
 * y no lleva botón —empacarlo con días de anticipación es pan duro—, pero se
 * ve para que el sábado no sorprenda a nadie.
 */
function Proximo({ e }: { e: Encargo }) {
  return (
    <article className="rounded-sa px-3 py-2 bg-white/70 border border-sa-green-ink/10">
      <p className="font-display text-lg leading-tight text-sa-green-ink truncate">{e.cliente}</p>
      <p className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/50 mt-0.5">
        {cuandoEnTarjeta(e, 'despues')} · {e.piezas} pieza{e.piezas === 1 ? '' : 's'}
      </p>
    </article>
  )
}

/** Un encargo ya empacado: compacto, porque ya no es trabajo sino un nombre. */function Empacado({ e, ocupado, onDevolver }: { e: Encargo; ocupado: boolean; onDevolver: () => void }) {
  return (
    <article className="rounded-sa-lg px-4 py-2.5 bg-sa-mint/10 border-2 border-sa-mint/40">
      <div className="flex items-center justify-between gap-3">
        <p className="font-display text-xl leading-tight text-sa-green-ink truncate">{e.cliente}</p>
        <span className="shrink-0 font-mono text-xs bg-sa-mint text-white rounded-full w-6 h-6 grid place-items-center" title="Empacado">
          ✓
        </span>
      </div>
      <div className="flex items-center justify-between gap-3 mt-0.5">
        <p className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/50 truncate">
          {e.folio != null ? `#${e.folio} · ` : ''}
          {e.piezas} pieza{e.piezas === 1 ? '' : 's'}
          {e.empacado_por ? ` · empacó ${e.empacado_por}` : ''}
        </p>
        {/* Devolver existe porque marcar de más pasa, y sin salida alguien
            «arregla» el error entregando un encargo que no está empacado. */}
        <button
          onClick={onDevolver}
          disabled={ocupado}
          className="shrink-0 font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/45 hover:text-sa-green-deep px-1 py-1 disabled:opacity-40"
          title="No estaba empacado, devolverlo a la cola"
        >
          Devolver
        </button>
      </div>
    </article>
  )
}

/**
 * El tablero completo. `ahora` es inyectable para poder mirarlo a cualquier
 * hora con datos de mentira.
 */
export function Tablero({
  encargos,
  ordenes,
  ahora = new Date(),
  ocupado,
  onEmpacar,
}: {
  encargos: Encargo[]
  ordenes: OrdenDeProduccion[]
  ahora?: Date
  ocupado: string | null
  onEmpacar: (e: Encargo, empacado: boolean) => void
}) {
  const columnas = columnasDeEmpaque(encargos, ahora)
  const avance = avanceDeProduccion(ordenes, ahora)
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()

  // La que sigue: la primera HORA de hoy que todavía tiene trabajo. Lo de días
  // anteriores ya va en carmín profundo por su cuenta; si se llevara también
  // el «sigue», la hora de las 12 dejaría de decir que es la próxima.
  // Igual con una hora que ya pasó: esa va en carmín profundo («se pasó la
  // hora») y el «sigue» es la próxima que todavía está a tiempo.
  const conTrabajo = (c: Columna) => c.encargos.some((e) => !e.empacado_at)
  const aTiempo = (c: Columna) =>
    c.tipo !== 'hora' || c.encargos.some((e) => !e.empacado_at && minutosDe(e) >= ahoraMin)
  const sigue = (
    columnas.find((c) => (c.tipo === 'hora' || c.tipo === 'sin-hora') && conTrabajo(c) && aTiempo(c)) ??
    columnas.find((c) => (c.tipo === 'hora' || c.tipo === 'sin-hora') && conTrabajo(c)) ??
    columnas.find((c) => c.tipo === 'manana' && conTrabajo(c))
  )?.clave

  return (
    <div className="flex gap-3 h-full overflow-x-auto pb-1">
      {columnas.map((c) => {
        const pendientes = c.encargos.filter((e) => !e.empacado_at)
        const empacados = c.encargos.filter((e) => e.empacado_at)
        const completa = pendientes.length === 0
        const esSigue = c.clave === sigue
        // Tarde: hay algo pendiente cuya hora ya pasó (o es de días antes).
        const tarde =
          !completa &&
          (c.tipo === 'atrasado' ||
            (c.tipo === 'hora' && pendientes.some((e) => minutosDe(e) < ahoraMin)))
        const primera = c.tipo === 'hora' && pendientes.length ? minutosDe(pendientes[0]) : null
        const cuanto = primera !== null ? enCuanto(primera, ahoraMin) : null
        const lejos = c.tipo === 'despues' || c.tipo === 'manana'
        const pct = c.encargos.length ? Math.round((empacados.length / c.encargos.length) * 100) : 0
        const suma = loQueHayQueEmpacar(pendientes)

        // Una hora ya cerrada se encoge y se apaga: ya no es trabajo, pero se
        // queda a la vista por si el cliente llega y hay que buscarlo.
        // La que sigue se lleva mas ancho: es donde estan las manos ahorita.
        const ancho =
          completa && !lejos
            ? 'flex-[0.5] min-w-[11rem]'
            : esSigue
              ? 'flex-[1.5] min-w-[20rem]'
              : c.tipo === 'despues'
                ? 'flex-[0.6] min-w-[12rem]'
                : c.tipo === 'manana'
                  ? 'flex-[0.8] min-w-[13rem]'
                  : 'flex-1 min-w-[13rem]'

        const cabeza = tarde
          ? 'bg-sa-green-deep text-sa-cream'
          : esSigue
            ? 'bg-sa-green text-sa-cream'
            : lejos
              ? 'bg-sa-cream-warm/70 text-sa-green-ink'
              : 'bg-sa-cream-warm text-sa-green-ink'

        const etiqueta = completa
          ? '✓ Todo listo'
          : tarde
            ? c.tipo === 'atrasado'
              ? 'Urgente'
              : 'Se pasó la hora'
            : esSigue
              ? cuanto
                ? `Sigue · ${cuanto}`
                : 'Sigue'
              : c.tipo === 'hora'
                ? ''
                : c.sufijo

        return (
          <section
            key={c.clave}
            className={[
              ancho,
              'flex flex-col min-h-0 rounded-sa-lg border-2 transition-all',
              lejos ? 'bg-sa-cream-warm/30' : 'bg-sa-cream-soft',
              esSigue || tarde ? 'border-sa-green shadow-[0_0_0_4px_rgba(216,27,74,0.12)]' : 'border-transparent',
              completa && !lejos ? 'opacity-60' : '',
            ].join(' ')}
          >
            <header className={['px-4 pt-3 pb-3 rounded-t-[16px]', cabeza].join(' ')}>
              <div className="flex items-baseline justify-between gap-2">
                <p className={['font-display leading-none whitespace-nowrap', c.tipo === 'hora' ? 'text-4xl' : 'text-3xl'].join(' ')}>
                  {c.titulo}
                  {c.tipo === 'hora' && <span className="text-lg opacity-70"> {c.sufijo}</span>}
                </p>
                {etiqueta && (
                  <span className="font-mono text-[11px] uppercase tracking-wide rounded-full px-2.5 py-1 bg-white/20 text-right">
                    {etiqueta}
                  </span>
                )}
              </div>
              <p className="font-body text-sm mt-1.5 opacity-85">
                {empacados.length} de {c.encargos.length} listo{c.encargos.length === 1 ? '' : 's'}
              </p>
              <div className="h-1.5 rounded-full bg-black/10 mt-2 overflow-hidden">
                <div
                  className={['h-full rounded-full transition-all', esSigue || tarde ? 'bg-sa-cream' : 'bg-sa-mint'].join(' ')}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </header>

            {/* Lo que hay que sacar del mostrador para esta hora, sumado por
                producto: quien empaca corta paquetes, no tarjetas. */}
            {suma.length > 0 && c.tipo !== 'despues' && (
              <div className="px-3 py-2.5 flex flex-wrap gap-1.5 border-b border-sa-green-ink/10">
                {suma.map((p) => {
                  const { sabor, medida } = partirNombreDeVenta(p.producto)
                  return (
                    <span
                      key={p.producto_id}
                      className="bg-white border border-sa-banana/50 rounded-full px-2.5 py-0.5 font-body text-sm text-sa-green-ink"
                    >
                      <span className="font-display text-lg tabular-nums">{p.cantidad}</span> {sabor}
                      {medida && <span className="text-sa-green-ink/50"> · {medida}</span>}
                    </span>
                  )
                })}
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
              {c.tipo === 'despues' && pendientes.map((e) => <Proximo key={e.id} e={e} />)}
              {c.tipo !== 'despues' && pendientes.map((e) => (
                <PorEmpacar
                  key={e.id}
                  e={e}
                  falta={panQueViene(e, avance)}
                  cuando={cuandoEnTarjeta(e, c.tipo)}
                  ocupado={ocupado === e.id}
                  onEmpacar={() => onEmpacar(e, true)}
                />
              ))}
              {empacados.map((e) => (
                <Empacado key={e.id} e={e} ocupado={ocupado === e.id} onDevolver={() => onEmpacar(e, false)} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

/**
 * «Cómo va producción»: una franja arriba del tablero con lo que la mesa de
 * producción lleva hecho hoy por sabor. Lo pidió la casa para que empaque se
 * entere sin ir a preguntar. No se pinta si hoy no hay órdenes.
 */
export function ComoVaProduccion({ ordenes, ahora = new Date() }: { ordenes: OrdenDeProduccion[]; ahora?: Date }) {
  const avance = avanceDeProduccion(ordenes, ahora)
  if (avance.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-display text-lg text-sa-green-ink mr-1">Cómo va producción:</span>
      {avance.map((a) => {
        const u = a.unidad === 'pieza' ? 'pzas' : 'moldes'
        const [tono, estado] =
          a.horneados > 0
            ? ['bg-sa-mint/15 border-sa-mint/50 text-sa-mint', `ya salieron ${a.horneados}`]
            : a.enHorno > 0
              ? ['bg-sa-banana/15 border-sa-banana/60 text-[#8a5a22]', `${a.enHorno} en el horno`]
              : a.armados > 0
                ? ['bg-white border-sa-green/30 text-sa-green-deep', 'se está haciendo']
                : ['bg-white border-sa-green-ink/15 text-sa-green-ink/60', 'no empieza']
        return (
          <span key={a.sabor} className={['rounded-full border px-3 py-1 font-body text-sm', tono].join(' ')}>
            <b className="text-sa-green-ink">{a.sabor}</b> {a.armados} de {a.moldes} {u} · {estado}
          </span>
        )
      })}
    </div>
  )
}

/** La leyenda de los tres estados: una vez, arriba, para quien llega nuevo. */export function Leyenda() {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/70">
      <span className="flex items-center gap-2">
        <i className="w-4 h-4 rounded border-2 border-dashed border-sa-green-ink/30 bg-sa-cream-soft" /> Esperando pan
      </span>
      <span className="flex items-center gap-2">
        <i className="w-4 h-4 rounded border-2 border-l-[6px] border-sa-banana bg-white" /> Ya hay pan · empácalo
      </span>
      <span className="flex items-center gap-2">
        <i className="w-4 h-4 rounded bg-sa-mint" /> Empacado
      </span>
      <span className="ml-auto text-sa-green-ink/45 normal-case tracking-normal font-body text-sm">
        Cada columna es una hora de entrega · la marcada en carmín es la que sigue
      </span>
    </div>
  )
}

/** La cabecera y el marco. Aparte para poder mirarla con datos de mentira. */
export function Pantalla({
  empleado,
  ahora,
  faltan,
  listos,
  total,
  error,
  onSalir,
  franja,
  children,
}: {
  empleado: { nombre: string }
  ahora: Date
  faltan: number
  listos: number
  total: number
  error: string | null
  onSalir: () => void
  /** Lo que va debajo de la leyenda: «cómo va producción». */
  franja?: ReactNode
  children: ReactNode
}) {
  const pct = total ? Math.round((listos / total) * 100) : 0
  const fecha = ahora.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
  const reloj = ahora.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })

  return (
    <div className="h-screen flex flex-col bg-sa-cream-paper text-sa-green-ink">
      <header className="bg-sa-green-deep text-sa-cream px-4 md:px-8 py-4 flex flex-wrap items-center gap-x-8 gap-y-3 shrink-0">
        <img src={`${import.meta.env.BASE_URL}logo-negativo.png`} alt="Hojaldras Lily" className="h-12 md:h-16 w-auto" />
        <div className="flex-1 min-w-[14rem]">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-sa-banana">Empaque · {fecha}</p>
          {/* El titular es la cola, no el total: «faltan 3» dice si hay algo que hacer. */}
          <h1 className="font-display text-3xl md:text-5xl leading-none mt-1">
            {faltan > 0 ? `Faltan ${faltan} por empacar` : total > 0 ? 'Todo empacado' : 'Nada apartado para hoy'}
          </h1>
        </div>
        {total > 0 && (
          <div className="w-full sm:w-80 lg:w-[28rem]">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-xs uppercase tracking-wide text-sa-cream/70">Listos hoy</span>
              <span className="font-display text-4xl leading-none">
                {listos} <span className="text-2xl text-sa-cream/60">de {total}</span>
              </span>
            </div>
            <div className="h-3 rounded-full bg-sa-cream/20 mt-2 overflow-hidden">
              <div className="h-full bg-sa-cream rounded-full transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}
        <div className="text-right">
          <p className="font-mono text-[11px] uppercase tracking-wide text-sa-cream/60">Ahora</p>
          <p className="font-display text-4xl leading-none tabular-nums">{reloj}</p>
        </div>
        <button
          onClick={onSalir}
          className="shrink-0 font-mono text-xs uppercase tracking-wide bg-sa-cream/10 hover:bg-sa-cream/20 rounded-full px-4 py-2 transition-colors"
        >
          {empleado.nombre} · Salir
        </button>
      </header>

      <div className="px-4 md:px-8 pt-3 shrink-0 space-y-2">
        {error && (
          <p className="font-body bg-sa-strawberry/15 border-l-4 border-sa-strawberry rounded-sa px-4 py-3">{error}</p>
        )}
        <Leyenda />
        {franja}
      </div>

      <main className="flex-1 min-h-0 px-4 md:px-8 py-3">{children}</main>
    </div>
  )
}
