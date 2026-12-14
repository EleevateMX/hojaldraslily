import type { ReactNode } from 'react'
import {
  diasHasta,
  horaEn12h,
  minutosDeHora,
  loQueHayQueEmpacarPorHora,
  partirNombreDeVenta,
  type OrdenDeProduccion,
  type ItemDeProduccion,
  type Encargo,
} from '@lily/supabase'
import { urlDeFoto } from '@lily/utils'

/**
 * Lo que se PINTA en la mesa de producción.
 *
 * Vive aparte de `App.tsx` por una razón práctica: `App` abre el cliente de
 * Supabase al cargarse, así que no se puede montar sin llaves y la pantalla
 * solo se podía revisar en la tienda. Esto se monta con datos de mentira y se
 * mira en un navegador (`mirar/produccion.html`) — que es como salieron los
 * tres defectos que nadie vio leyendo el código (§4).
 *
 * 14/12/26 — Rehecha para el monitor horizontal de la mesa. La casa pidió que
 * se vea **cuántas masas quedan** sin buscarlas: antes era un «Apuntar masas»
 * chiquito debajo del sabor. Ahora cada sabor es un renglón ancho con cuatro
 * cosas que se leen de lejos —qué es, cuánto falta, cuántas masas quedan y los
 * botones— y a la derecha va «para qué hora» con lo encargado del día.
 */

/** Cuántos le faltan a un renglón. */
function faltaDe(i: ItemDeProduccion): number {
  return Math.max(0, i.moldes - i.armados)
}

/**
 * Cuántas masas le quedan a la mesa, en grande.
 *
 * Lo **teclea producción**, no lo calcula el sistema: una masa no rinde
 * siempre los mismos moldes y quien la está amasando lo sabe mejor que
 * cualquier cuenta. Sirve para contestar lo único que se pregunta a media
 * mañana en esa mesa — «¿alcanza para lo que falta?».
 *
 * Sin apuntar se lee **«—»** y no «0», que es la misma regla de
 * `paquetes_posibles = null` (§4): la ausencia de un dato no es un cero.
 *
 * Se pone en carmín cuando queda **una o ninguna** y al sabor todavía le
 * faltan moldes: es el aviso de «hay que amasar» antes de quedarse parados.
 *
 * Los botones son −/+ y el número se **toca para teclearlo**: ajustar de uno
 * en uno es el gesto de la mesa, pero al empezar el día se escribe «8» de
 * golpe y no se toca «+» ocho veces.
 */
export function Masas({
  item,
  ocupado,
  onApuntar,
}: {
  item: ItemDeProduccion
  ocupado: boolean
  onApuntar: (masas: number | null) => void
}) {
  function teclear() {
    const r = window.prompt(
      `¿Cuántas masas quedan de ${item.sabor}?\n(vacío = borrar la cuenta)`,
      item.masas === null ? '' : String(item.masas),
    )
    if (r === null) return
    const limpio = r.trim()
    if (limpio === '') return onApuntar(null)
    const n = Number(limpio)
    if (!Number.isFinite(n) || n < 0) return
    onApuntar(Math.floor(n))
  }

  const sinDato = item.masas === null
  const alerta = !sinDato && item.masas! <= 1 && faltaDe(item) > 0
  const tono = alerta ? 'text-sa-green-deep' : 'text-[#8a5a22]'
  const boton = [
    'w-14 h-14 shrink-0 rounded-sa border-2 bg-white font-display text-3xl leading-none',
    'active:scale-95 transition-transform disabled:opacity-25',
    alerta ? 'border-sa-green-deep/40 text-sa-green-deep' : 'border-sa-banana/50 text-[#8a5a22]',
  ].join(' ')

  return (
    <div
      className={[
        'flex items-center justify-between gap-2 rounded-sa-lg border-2 px-2.5 py-2',
        alerta
          ? 'border-sa-green-deep bg-sa-green-deep/[0.06]'
          : sinDato
            ? 'border-dashed border-sa-green-ink/25 bg-sa-cream-soft'
            : 'border-sa-banana bg-sa-cream-soft',
      ].join(' ')}
    >
      <button
        disabled={ocupado || sinDato || item.masas! <= 0}
        onClick={() => onApuntar(item.masas! - 1)}
        className={boton}
        title="Se gastó una masa"
        aria-label="Se gastó una masa"
      >
        −
      </button>
      <button disabled={ocupado} onClick={teclear} className="flex-1 text-center disabled:opacity-50" title="Teclear cuántas quedan">
        <span className={['block font-display text-5xl leading-none tabular-nums', sinDato ? 'text-sa-green-ink/40' : tono].join(' ')}>
          {sinDato ? '—' : item.masas}
        </span>
        <span className={['block font-mono text-[10px] uppercase tracking-wide mt-1', sinDato ? 'text-sa-green-ink/50' : tono].join(' ')}>
          {sinDato
            ? 'toca para apuntar'
            : alerta
              ? item.masas === 0
                ? '¡no quedan masas!'
                : '¡queda 1 masa!'
              : `masa${item.masas === 1 ? '' : 's'} queda${item.masas === 1 ? '' : 'n'}`}
        </span>
      </button>
      <button
        disabled={ocupado}
        onClick={() => onApuntar((item.masas ?? 0) + 1)}
        className={boton}
        title="Llegó otra masa"
        aria-label="Llegó otra masa"
      >
        +
      </button>
    </div>
  )
}

/**
 * Un renglón: un sabor de una orden.
 *
 * En el monitor de la mesa va en una sola fila ancha (foto · sabor · cuánto
 * falta · masas · botones); en una pantalla angosta se parte en dos sin
 * perder ninguna de las cuatro cosas.
 */
export function Fila({
  item,
  orden,
  ahora,
  ocupado,
  onMarcar,
  onApuntarMasas,
}: {
  item: ItemDeProduccion
  orden: OrdenDeProduccion
  ahora: Date
  ocupado: boolean
  onMarcar: (armados: number) => void
  onApuntarMasas: (masas: number | null) => void
}) {
  const foto = urlDeFoto(item.imagen_url, import.meta.env.BASE_URL)
  const falta = faltaDe(item)
  const listo = falta === 0
  // No se puede desarmar lo que ya se fue al horno o ya salió de él.
  const piso = item.enHorno + item.horneados
  // Un molde de guayaba y una rosca se cuentan distinto, y los botones
  // tienen que decirlo.
  const unidad = item.unidad === 'pieza' ? 'pieza' : 'molde'
  const pct = item.moldes > 0 ? Math.min(100, Math.round((item.armados / item.moldes) * 100)) : 0

  // La hora manda: es lo que decide qué se arma primero. Lo que se pasó va
  // en carmín profundo, el color de la alarma de la casa (§4). Solo se pasa
  // lo que FALTA: un renglón terminado a las 12:05 ya no es problema.
  const min = minutosDeHora(orden.hora_objetivo)
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
  const tarde = min !== null && !listo && diasHasta(orden.fecha, ahora) <= 0 && (diasHasta(orden.fecha, ahora) < 0 || ahoraMin > min)

  return (
    <div
      className={[
        'rounded-sa-lg border-2 p-4 grid gap-x-5 gap-y-3 items-center',
        'grid-cols-[auto_1fr] xl:grid-cols-[4.5rem_minmax(0,1fr)_11rem_15rem_17rem]',
        listo ? 'bg-sa-mint/[0.07] border-sa-mint/35' : tarde ? 'bg-white border-sa-green-deep/40' : 'bg-white border-sa-green-ink/[0.08]',
      ].join(' ')}
    >
      {foto ? (
        <img src={foto} alt="" className="w-16 h-16 xl:w-[4.5rem] xl:h-[4.5rem] object-contain" />
      ) : (
        <div className="w-16 h-16 xl:w-[4.5rem] xl:h-[4.5rem] rounded-sa bg-sa-cream-warm" />
      )}

      <div className="min-w-0">
        <p className="font-display text-2xl xl:text-[1.75rem] leading-tight text-sa-green-ink">{item.sabor}</p>
        <p className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/50 mt-0.5">
          {/* En piezas no se escribe «moldes de 48»: una rosca no sale de un
              molde, y anunciarle uno es anunciar cuadros que no existen. */}
          {item.unidad === 'pieza' ? 'se cuenta por piezas' : `moldes de ${item.molde ?? 48} cuadros`}
        </p>
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          {orden.hora_objetivo && (
            <span
              className={[
                'font-body text-xs rounded-full px-2.5 py-0.5',
                tarde ? 'bg-sa-green-deep text-sa-cream' : listo ? 'bg-sa-cream-warm' : 'bg-sa-green/10 text-sa-green-deep',
              ].join(' ')}
            >
              {tarde ? 'Se pasó de las ' : 'Para las '}
              {horaEn12h(orden.hora_objetivo)}
            </span>
          )}
          <span className="font-body text-xs rounded-full px-2.5 py-0.5 bg-sa-blueberry/15 text-[#5d4470]">
            Orden #{orden.folio}
          </span>
          {item.enHorno > 0 && (
            <span className="font-body text-xs rounded-full px-2.5 py-0.5 bg-sa-banana/20 text-[#8a5a22]">
              {item.enHorno} en el horno
            </span>
          )}
          {item.horneados > 0 && (
            <span className="font-body text-xs rounded-full px-2.5 py-0.5 bg-sa-mint/15 text-sa-mint">
              {item.horneados} ya {item.horneados === 1 ? 'salió' : 'salieron'}
            </span>
          )}
          {orden.nota && (
            <span className="font-body text-xs rounded-full px-2.5 py-0.5 bg-sa-cream-warm truncate max-w-[16rem]" title={orden.nota}>
              {orden.nota}
            </span>
          )}
        </div>
      </div>

      {/* Cuánto falta: el número que se busca de lejos. */}
      <div className="col-span-2 xl:col-span-1 text-center">
        <p className={['font-display text-5xl leading-none tabular-nums', listo ? 'text-sa-mint' : 'text-sa-green-ink'].join(' ')}>
          {item.armados}
          <span className="text-2xl text-sa-green-ink/35"> / {item.moldes}</span>
        </p>
        <p className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/50 mt-1">
          {listo ? '✓ todo armado' : `faltan ${falta} ${unidad}${falta === 1 ? '' : 's'}`}
        </p>
        {!listo && (
          <div className="h-2 rounded-full bg-sa-green-ink/10 overflow-hidden mt-2 mx-auto max-w-[11rem]">
            <div className="h-full bg-sa-green transition-all" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>

      <div className="col-span-2 xl:col-span-1">
        <Masas item={item} ocupado={ocupado} onApuntar={onApuntarMasas} />
      </div>

      <div className="col-span-2 xl:col-span-1">
        <div className="grid grid-cols-2 gap-2">
          <button
            disabled={ocupado || listo}
            onClick={() => onMarcar(item.armados + 1)}
            className="h-14 rounded-sa bg-sa-green text-sa-cream font-display text-xl active:scale-95 transition-transform disabled:opacity-30"
          >
            +1 {unidad}
          </button>
          {/* «Ya está» evita sumar a mano hasta el número pedido, que es lo
              que se hace 9 de cada 10 veces. */}
          <button
            disabled={ocupado || listo}
            onClick={() => onMarcar(item.moldes)}
            className="h-14 rounded-sa bg-sa-green-deep text-sa-cream font-display text-xl active:scale-95 transition-transform disabled:opacity-30"
          >
            Ya está
          </button>
        </div>
        <button
          disabled={ocupado || item.armados <= piso}
          onClick={() => onMarcar(Math.max(piso, item.armados - 1))}
          className="mt-1.5 w-full font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/45 hover:text-sa-green-deep py-1 disabled:opacity-0"
          title="Me pasé, quitar uno"
        >
          − Me pasé, quitar uno
        </button>
      </div>
    </div>
  )
}

/**
 * Lo encargado para HOY, por hora y por producto: «¿qué hay que tener antes
 * de las 12? — diez de jamón y queso y cinco Fiesta». Una orden dice cuánto
 * hornear; esto dice **para cuándo**, que es lo que decide qué molde se arma
 * primero.
 *
 * Solo lo de hoy (o sin fecha, que cuenta como hoy). Una hora que ya quedó
 * toda empacada se queda en la lista con su palomita, apagada: así se ve que
 * el día va avanzando y no que algo desapareció.
 */
export function ParaQueHora({ encargos, ahora = new Date() }: { encargos: Encargo[]; ahora?: Date }) {
  const deHoy = encargos.filter((e) => e.fecha_entrega === null || diasHasta(e.fecha_entrega, ahora) <= 0)
  const todas = loQueHayQueEmpacarPorHora(deHoy)
  const pendientes = loQueHayQueEmpacarPorHora(deHoy.filter((e) => !e.empacado_at))
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
  const sigue = pendientes[0]?.minutos

  return (
    <aside className="bg-sa-cream-soft rounded-sa-lg p-5 min-h-0 overflow-y-auto">
      <h2 className="font-display text-2xl text-sa-green-ink flex items-baseline gap-3">
        Para qué hora
        <span className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/45">encargos de hoy</span>
      </h2>
      {todas.length === 0 ? (
        <p className="font-body text-sa-green-ink/55 mt-4">Hoy no hay encargos apartados.</p>
      ) : (
        <div className="mt-4 space-y-1">
          {todas.map((f) => {
            const p = pendientes.find((x) => x.minutos === f.minutos)
            const hecha = !p
            const esSigue = !hecha && f.minutos === sigue
            const paso = !hecha && f.minutos !== null && f.minutos + 59 < ahoraMin
            const titulo = f.minutos === null ? 'Sin hora' : horaEn12h(`${Math.floor(f.minutos / 60)}:00`)
            return (
              <div
                key={f.minutos ?? 'sin-hora'}
                className={['border-l-4 pl-4 py-2', esSigue || paso ? 'border-sa-green' : 'border-sa-green-ink/15'].join(' ')}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <p
                    className={[
                      'font-display text-2xl',
                      hecha ? 'text-sa-green-ink/40' : esSigue || paso ? 'text-sa-green-deep' : 'text-sa-green-ink',
                    ].join(' ')}
                  >
                    {titulo}
                  </p>
                  <span className={['font-mono text-[11px] uppercase tracking-wide', hecha ? 'text-sa-mint' : 'text-sa-green-deep'].join(' ')}>
                    {hecha ? '✓ empacado' : paso ? 'se pasó' : esSigue ? 'sigue' : ''}
                  </span>
                </div>
                {p && (
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {p.lista.map((x) => {
                      const { sabor, medida } = partirNombreDeVenta(x.producto)
                      return (
                        <span
                          key={x.producto_id}
                          className="bg-white border border-sa-banana/50 rounded-full px-2.5 py-0.5 font-body text-sm text-sa-green-ink"
                        >
                          <span className="font-display text-lg tabular-nums">{x.cantidad}</span> {sabor}
                          {medida && <span className="text-sa-green-ink/50"> · {medida}</span>}
                        </span>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
      <p className="mt-5 font-body text-sm text-sa-green-ink/70 bg-white rounded-sa px-3 py-2.5 border border-dashed border-sa-green-ink/20">
        <b>Masas:</b> el número lo pone la mesa con − y +, o tocándolo para escribirlo. Si queda una o ninguna y al
        sabor todavía le faltan moldes, el recuadro se pone en carmín: hay que amasar.
      </p>
    </aside>
  )
}

/** Las órdenes por día, cada renglón como `Fila`, con «para qué hora» a la derecha. */
export function Mesa({
  ordenes,
  encargos,
  ahora = new Date(),
  ocupado,
  onMarcar,
  onApuntarMasas,
}: {
  ordenes: OrdenDeProduccion[]
  encargos: Encargo[]
  ahora?: Date
  ocupado: string | null
  onMarcar: (item: ItemDeProduccion, armados: number) => void
  onApuntarMasas: (item: ItemDeProduccion, masas: number | null) => void
}) {
  const dias = ordenesPorDia(ordenes, ahora)

  return (
    <div className="h-full grid gap-5 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_28rem] min-h-0">
      <section className="min-h-0 overflow-y-auto pr-1 space-y-5">
        {dias.length === 0 ? (
          <div className="text-center py-20">
            <img src={`${import.meta.env.BASE_URL}hojaldra.png`} alt="" className="h-32 mx-auto opacity-70 mb-5" />
            <p className="font-display text-3xl">No hay nada pendiente</p>
            <p className="font-body text-sa-green-ink/60 mt-2 max-w-sm mx-auto">
              Cuando gerencia mande a hacer algo, aparece aquí solo. No hace falta recargar.
            </p>
          </div>
        ) : (
          dias.map((d) => {
            // Dentro del día, lo que falta arriba y lo terminado abajo: lo que
            // ya está armado no tiene que estorbar a lo que sigue.
            const filas = d.ordenes.flatMap((o) => o.items.map((i) => ({ o, i })))
            const ordenadas = [...filas.filter((f) => faltaDe(f.i) > 0), ...filas.filter((f) => faltaDe(f.i) === 0)]
            return (
              <div key={d.fecha} className="space-y-3">
                {/* El separador del día. Lo que se quedó de antes va en carmín
                    profundo, el color de la alarma de la casa (§4). */}
                <div className="flex items-baseline gap-3">
                  <h2
                    className={[
                      'font-display text-2xl',
                      d.vencido ? 'text-sa-green-deep' : d.hoy ? 'text-sa-green-ink' : 'text-sa-green-ink/55',
                    ].join(' ')}
                  >
                    {d.titulo}
                  </h2>
                  {d.hoy && (
                    <span className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/45">
                      ordenado por la hora en que se necesita
                    </span>
                  )}
                  <div className="h-px flex-1 bg-sa-green-ink/10" />
                  <p className="font-mono text-xs uppercase tracking-wide text-sa-green-ink/45">
                    {d.faltan > 0 ? `faltan ${d.faltan}` : '✓ listo'}
                  </p>
                </div>
                {ordenadas.map(({ o, i }) => (
                  <Fila
                    key={i.id}
                    item={i}
                    orden={o}
                    ahora={ahora}
                    ocupado={ocupado === i.id}
                    onMarcar={(n) => onMarcar(i, n)}
                    onApuntarMasas={(m) => onApuntarMasas(i, m)}
                  />
                ))}
              </div>
            )
          })
        )}
      </section>
      <ParaQueHora encargos={encargos} ahora={ahora} />
    </div>
  )
}

/** Las cuentas de la cabecera: lo de hoy y lo que se quedó de antes. */
export function cuentasDeLaMesa(ordenes: OrdenDeProduccion[], ahora = new Date()) {
  const dias = ordenesPorDia(ordenes, ahora)
  const actuales = dias.filter((d) => d.vencido || d.hoy).flatMap((d) => d.ordenes.flatMap((o) => o.items))
  const conMasas = actuales.filter((i) => i.masas !== null)
  return {
    vencidos: dias.filter((d) => d.vencido).reduce((s, d) => s + d.faltan, 0),
    deHoy: dias.filter((d) => d.hoy).reduce((s, d) => s + d.faltan, 0),
    pendientes: dias.reduce((s, d) => s + d.faltan, 0),
    /** `null` si nadie ha apuntado masas: se pinta «—», no «0». */
    masas: conMasas.length ? conMasas.reduce((s, i) => s + (i.masas ?? 0), 0) : null,
    enHorno: actuales.reduce((s, i) => s + i.enHorno, 0),
  }
}

/** La cabecera y el marco de la pantalla. Aparte para poder mirarla con datos de mentira. */
export function Pantalla({
  empleado,
  ordenes,
  ahora,
  error,
  onSalir,
  children,
}: {
  empleado: { nombre: string }
  ordenes: OrdenDeProduccion[]
  ahora: Date
  error: string | null
  onSalir: () => void
  children: ReactNode
}) {
  const c = cuentasDeLaMesa(ordenes, ahora)
  // Un solo titular, y el más urgente: lo que se quedó de días pasados duele
  // antes que lo de hoy, y lo de hoy antes que lo del sábado.
  const titular =
    c.vencidos > 0
      ? `Se quedaron ${c.vencidos} de antes`
      : c.deHoy > 0
        ? `Faltan ${c.deHoy} por armar hoy`
        : c.pendientes > 0
          ? `Hoy nada · ${c.pendientes} para después`
          : 'Todo al día'
  const fecha = ahora.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
  const reloj = ahora.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })
  const cifra = (n: number | null, texto: string) => (
    <div className="text-center px-4 border-l border-sa-cream/20">
      <p className="font-display text-5xl leading-none tabular-nums">{n === null ? '—' : n}</p>
      <p className="font-mono text-[11px] uppercase tracking-wide text-sa-cream/70 mt-1">{texto}</p>
    </div>
  )

  return (
    <div className="h-screen flex flex-col bg-sa-cream-paper text-sa-green-ink">
      <header className="bg-sa-green-deep text-sa-cream px-4 md:px-8 py-4 flex flex-wrap items-center gap-x-6 gap-y-3 shrink-0">
        <img src={`${import.meta.env.BASE_URL}logo-negativo.png`} alt="Hojaldras Lily" className="h-12 md:h-16 w-auto" />
        <div className="flex-1 min-w-[14rem]">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-sa-banana">Producción · {fecha}</p>
          <h1 className="font-display text-3xl md:text-5xl leading-none mt-1">{titular}</h1>
        </div>
        <div className="flex items-center">
          {cifra(c.vencidos + c.deHoy, 'faltan por armar')}
          {cifra(c.masas, 'masas quedan')}
          {cifra(c.enHorno, 'en el horno')}
          <div className="text-right pl-5 border-l border-sa-cream/20">
            <p className="font-mono text-[11px] uppercase tracking-wide text-sa-cream/60">Ahora</p>
            <p className="font-display text-4xl leading-none tabular-nums">{reloj}</p>
          </div>
        </div>
        <button
          onClick={onSalir}
          className="shrink-0 font-mono text-xs uppercase tracking-wide bg-sa-cream/10 hover:bg-sa-cream/20 rounded-full px-4 py-2 transition-colors"
        >
          {empleado.nombre} · Salir
        </button>
      </header>
      {error && (
        <p className="mx-4 md:mx-8 mt-3 font-body bg-sa-strawberry/15 border-l-4 border-sa-strawberry rounded-sa px-4 py-3">
          {error}
        </p>
      )}
      <main className="flex-1 min-h-0 px-4 md:px-8 py-4">{children}</main>
    </div>
  )
}

/** Un día de la tabla de producción, con su rótulo ya escrito. */
interface DiaDeOrdenes {
  fecha: string
  titulo: string
  /** Se quedó en un día que ya pasó: es lo primero que duele. */
  vencido: boolean
  /** Es para hoy. Lo que la mesa tiene que hacer en este turno. */
  hoy: boolean
  ordenes: OrdenDeProduccion[]
  /** Moldes que faltan por armar en todo el día. */
  faltan: number
}

/**
 * Las órdenes partidas por día, lo que se hace HOY primero.
 *
 * La casa lo pidió así: la mesa de producción trabaja **el día**, no una lista
 * corrida de todo lo que haya abierto. El orden es el del dolor: lo que se
 * quedó de días pasados va **arriba** —lleva esperando—, luego hoy, y después
 * lo que viene. Una orden del viernes capturada el lunes sigue siendo del
 * viernes.
 */
export function ordenesPorDia(ordenes: OrdenDeProduccion[], hoy = new Date()): DiaDeOrdenes[] {
  const dias = new Map<string, OrdenDeProduccion[]>()
  for (const o of ordenes) {
    const l = dias.get(o.fecha) ?? []
    l.push(o)
    dias.set(o.fecha, l)
  }
  return [...dias.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([fecha, lista]) => {
      const d = diasHasta(fecha, hoy)
      return {
        fecha,
        titulo: tituloDeFecha(fecha, hoy),
        vencido: d < 0,
        hoy: d === 0,
        // Dentro del día, **por hora**, que es lo que decide qué se hace
        // primero. Lo que no trae hora se va al final y ahí sí manda el
        // folio: a un dato que no está dicho no se le inventa una hora.
        ordenes: [...lista].sort((x, y) => {
          const hx = minutosDeHora(x.hora_objetivo)
          const hy = minutosDeHora(y.hora_objetivo)
          if (hx === hy) return x.folio - y.folio
          if (hx === null) return 1
          if (hy === null) return -1
          return hx - hy
        }),
        faltan: lista.reduce((s, o) => s + o.items.reduce((x, i) => x + faltaDe(i), 0), 0),
      }
    })
}

/**
 * El rótulo del separador. «Hoy» y «Mañana» van delante porque es lo que se
 * pregunta, pero el día y el número van **siempre detrás**: a media mañana
 * del día siguiente, un «Hoy» a secas ya no dice de qué día hablaba.
 */
function tituloDeFecha(fecha: string, hoy: Date): string {
  const dia = new Date(fecha + 'T12:00:00')
  const largo = dia.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric' })
  const conMayuscula = largo.charAt(0).toUpperCase() + largo.slice(1)
  const d = diasHasta(fecha, hoy)
  if (d === 0) return `Hoy · ${largo}`
  if (d === 1) return `Mañana · ${largo}`
  if (d < 0) return `Se quedó · ${largo}`
  return conMayuscula
}
