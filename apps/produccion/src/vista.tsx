import { useState, type ReactNode } from 'react'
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
 * Teclado grande para escribir cuántas masas quedan.
 *
 * Antes se escribía con `window.prompt`, que en la pantalla táctil de la mesa
 * sacaba el teclado de Windows (o nada, si no hay teclado). La mesa la usan
 * personas de 45 años para arriba con las manos en la masa: aquí van números
 * de 80 px, una pregunta escrita en grande y dos botones claros.
 */
export function TecladoDeMasas({
  sabor,
  valor,
  onGuardar,
  onCerrar,
}: {
  sabor: string
  valor: number | null
  onGuardar: (masas: number | null) => void
  onCerrar: () => void
}) {
  const [texto, setTexto] = useState(valor === null ? '' : String(valor))
  // El primer número que se toca REEMPLAZA al que estaba: quien ve «3» y
  // toca «5» quiere decir cinco, no treinta y cinco.
  const [nuevo, setNuevo] = useState(true)
  const tecla = 'h-20 rounded-sa-lg font-display text-4xl active:scale-95 transition-transform'
  function poner(d: string) {
    setTexto((t) => (nuevo || t === '0' ? d : t.length >= 3 ? t : t + d))
    setNuevo(false)
  }

  return (
    <div className="fixed inset-0 z-50 bg-sa-green-ink/60 grid place-items-center p-4" onClick={onCerrar}>
      <div className="bg-sa-cream-soft rounded-sa-lg shadow-sa w-full max-w-md p-7" onClick={(e) => e.stopPropagation()}>
        <p className="font-body text-xl text-sa-green-ink/70 text-center">{sabor}</p>
        <p className="font-display text-3xl text-sa-green-ink text-center mt-1">¿Cuántas masas te quedan?</p>
        <p className="font-display text-7xl text-center text-[#8a5a22] my-5 h-20 tabular-nums">{texto === '' ? '—' : texto}</p>
        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} onClick={() => poner(d)} className={`${tecla} bg-white text-sa-green-ink border-2 border-sa-banana/40`}>
              {d}
            </button>
          ))}
          <button onClick={() => { setTexto(''); setNuevo(false) }} className={`${tecla} bg-sa-cream-warm text-sa-green-ink text-2xl`}>
            Borrar
          </button>
          <button onClick={() => poner('0')} className={`${tecla} bg-white text-sa-green-ink border-2 border-sa-banana/40`}>
            0
          </button>
          <button onClick={() => { setTexto((t) => t.slice(0, -1)); setNuevo(false) }} className={`${tecla} bg-sa-cream-warm text-sa-green-ink`} aria-label="Quitar el último número">
            ⌫
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 mt-5">
          <button onClick={onCerrar} className="h-16 rounded-sa-lg border-2 border-sa-green-ink/20 font-display text-2xl text-sa-green-ink">
            Cancelar
          </button>
          <button
            onClick={() => onGuardar(texto === '' ? null : Number(texto))}
            className="h-16 rounded-sa-lg bg-sa-mint text-white font-display text-2xl active:scale-95 transition-transform"
          >
            Guardar
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * ① Las masas que le quedan a la mesa.
 *
 * Lo **teclea producción**, no lo calcula el sistema: una masa no rinde
 * siempre los mismos moldes y quien la amasa lo sabe mejor que cualquier
 * cuenta. Sin apuntar se lee **«—»** y no «0» (§4): la ausencia de un dato no
 * es un cero.
 *
 * 14/12/26 — La casa pidió que fuera «muy intuitivo, tipo: aquí colocas la
 * masa que queda», porque la mesa la usan personas de 45+. Por eso lleva su
 * número de paso, la instrucción escrita, y cada botón dice con palabras lo
 * que hace («Se acabó una», «Llegó una») en vez de un − y un + sueltos.
 *
 * Se pone en carmín cuando queda **una o ninguna** y al sabor todavía le
 * faltan moldes: es el aviso de «hay que amasar» antes de quedarse parados.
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
  const [teclado, setTeclado] = useState(false)
  const sinDato = item.masas === null
  const alerta = !sinDato && item.masas! <= 1 && faltaDe(item) > 0
  const color = alerta ? 'text-sa-green-deep' : 'text-[#8a5a22]'
  const boton = [
    'flex flex-col items-center justify-center w-24 h-20 shrink-0 rounded-sa-lg border-2 bg-white',
    'active:scale-95 transition-transform disabled:opacity-30',
    alerta ? 'border-sa-green-deep/40 text-sa-green-deep' : 'border-sa-banana/60 text-[#8a5a22]',
  ].join(' ')

  return (
    <div
      className={[
        'rounded-sa-lg border-2 p-3 h-full',
        alerta ? 'border-sa-green-deep bg-sa-green-deep/[0.06]' : 'border-sa-banana bg-sa-cream-soft',
      ].join(' ')}
    >
      <p className={['font-display text-xl leading-tight', alerta ? 'text-sa-green-deep' : 'text-sa-green-ink'].join(' ')}>
        ① Aquí pones las masas que te quedan
      </p>
      <div className="flex items-center gap-3 mt-2">
        <button
          disabled={ocupado || sinDato || item.masas! <= 0}
          onClick={() => onApuntar(item.masas! - 1)}
          className={boton}
        >
          <span className="font-display text-4xl leading-none">−</span>
          <span className="font-body text-sm font-semibold mt-1">Se acabó una</span>
        </button>
        <button
          disabled={ocupado}
          onClick={() => setTeclado(true)}
          className="flex-1 min-w-0 text-center rounded-sa-lg py-1 hover:bg-white/60 disabled:opacity-50"
        >
          <span className={['block font-display text-6xl leading-none tabular-nums', sinDato ? 'text-sa-green-ink/35' : color].join(' ')}>
            {sinDato ? '—' : item.masas}
          </span>
          <span className={['block font-body text-base font-semibold mt-1', sinDato ? 'text-sa-green-ink/60' : color].join(' ')}>
            {sinDato
              ? 'Toca aquí para escribir'
              : alerta
                ? item.masas === 0
                  ? '¡Ya no hay masa! Hay que amasar'
                  : '¡Queda 1! Hay que amasar'
                : `masa${item.masas === 1 ? '' : 's'}`}
          </span>
        </button>
        <button disabled={ocupado} onClick={() => onApuntar((item.masas ?? 0) + 1)} className={boton}>
          <span className="font-display text-4xl leading-none">+</span>
          <span className="font-body text-sm font-semibold mt-1">Llegó una</span>
        </button>
      </div>
      {teclado && (
        <TecladoDeMasas
          sabor={item.sabor}
          valor={item.masas}
          onCerrar={() => setTeclado(false)}
          onGuardar={(m) => {
            setTeclado(false)
            onApuntar(m)
          }}
        />
      )}
    </div>
  )
}

/**
 * ② Los panes que se llevan hechos.
 *
 * Cada vez que la mesa termina un molde toca **«+ Hice 1 molde»** y eso lo
 * ven al momento gerencia (Admin → Producción) y Empaque (que sabe que su pan
 * ya viene). Va con palabras y en grande por la misma razón que las masas.
 */
export function PanesHechos({
  item,
  ocupado,
  onMarcar,
}: {
  item: ItemDeProduccion
  ocupado: boolean
  onMarcar: (armados: number) => void
}) {
  const falta = faltaDe(item)
  const listo = falta === 0
  // No se puede desarmar lo que ya se fue al horno o ya salió de él.
  const piso = item.enHorno + item.horneados
  const unidad = item.unidad === 'pieza' ? 'pieza' : 'molde'
  const plural = (n: number) => `${n} ${unidad}${n === 1 ? '' : 's'}`
  const pct = item.moldes > 0 ? Math.min(100, Math.round((item.armados / item.moldes) * 100)) : 0

  return (
    <div
      className={[
        'rounded-sa-lg border-2 p-3 h-full',
        listo ? 'border-sa-mint/50 bg-sa-mint/[0.08]' : 'border-sa-green/25 bg-white',
      ].join(' ')}
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-xl leading-tight text-sa-green-ink">② Producción de panes</p>
        <p className={['font-display text-3xl leading-none tabular-nums', listo ? 'text-sa-mint' : 'text-sa-green-ink'].join(' ')}>
          {item.armados}
          <span className="text-xl text-sa-green-ink/45"> de {plural(item.moldes)}</span>
        </p>
      </div>
      <div className="h-2.5 rounded-full bg-sa-green-ink/10 overflow-hidden mt-2">
        <div className={['h-full transition-all', listo ? 'bg-sa-mint' : 'bg-sa-green'].join(' ')} style={{ width: `${pct}%` }} />
      </div>

      {listo ? (
        <p className="font-display text-2xl text-sa-mint mt-3 text-center">✓ Terminado · ya lo ve gerencia y empaque</p>
      ) : (
        <div className="grid grid-cols-[1fr_auto] gap-2 mt-3">
          <button
            disabled={ocupado}
            onClick={() => onMarcar(item.armados + 1)}
            className="h-16 rounded-sa-lg bg-sa-green text-sa-cream font-display text-2xl active:scale-95 transition-transform disabled:opacity-40"
          >
            + Hice 1 {unidad}
          </button>
          {/* «Terminé todos» evita sumar a mano hasta el número pedido, que
              es lo que se hace 9 de cada 10 veces. */}
          <button
            disabled={ocupado}
            onClick={() => onMarcar(item.moldes)}
            className="h-16 px-5 rounded-sa-lg bg-sa-green-deep text-sa-cream font-display text-xl active:scale-95 transition-transform disabled:opacity-40"
          >
            Terminé todos
          </button>
        </div>
      )}
      <div className="flex items-center justify-between gap-3 mt-2">
        <p className="font-body text-base text-sa-green-ink/70">
          {listo ? '' : `Faltan ${plural(falta)}`}
          {item.enHorno > 0 && ` · ${item.enHorno} en el horno`}
          {item.horneados > 0 && ` · ${item.horneados} ya ${item.horneados === 1 ? 'salió' : 'salieron'}`}
        </p>
        <button
          disabled={ocupado || item.armados <= piso}
          onClick={() => onMarcar(Math.max(piso, item.armados - 1))}
          className="shrink-0 font-body text-sm text-sa-green-ink/55 underline decoration-dotted px-2 py-1 disabled:hidden"
        >
          Me equivoqué, quitar 1
        </button>
      </div>
    </div>
  )
}

/**
 * Un sabor de una orden: quién es y para cuándo a la izquierda, y los dos
 * pasos (① masas, ② panes) uno junto al otro. En pantalla angosta se apilan.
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
  const listo = faltaDe(item) === 0
  // Lo que se pasó va en carmín profundo, el color de la alarma de la casa
  // (§4). Solo se pasa lo que FALTA: lo terminado a las 12:05 ya no es problema.
  const min = minutosDeHora(orden.hora_objetivo)
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
  const dias = diasHasta(orden.fecha, ahora)
  const tarde = min !== null && !listo && (dias < 0 || (dias === 0 && ahoraMin > min))

  return (
    <div
      className={[
        'rounded-sa-lg border-2 p-4 grid gap-4 items-stretch',
        'grid-cols-1 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,1.15fr)_minmax(0,1.15fr)]',
        listo ? 'bg-sa-mint/[0.05] border-sa-mint/30' : tarde ? 'bg-white border-sa-green-deep/50' : 'bg-white border-sa-green-ink/[0.08]',
      ].join(' ')}
    >
      <div className="flex items-center gap-4 min-w-0">
        {foto ? (
          <img src={foto} alt="" className="w-20 h-20 object-contain shrink-0" />
        ) : (
          <div className="w-20 h-20 rounded-sa bg-sa-cream-warm shrink-0" />
        )}
        <div className="min-w-0">
          <p className="font-display text-3xl leading-tight text-sa-green-ink">{item.sabor}</p>
          <p className="font-body text-base text-sa-green-ink/60 mt-0.5">
            {/* En piezas no se escribe «moldes de 48»: una rosca no sale de un molde. */}
            {item.unidad === 'pieza' ? 'Se cuenta por piezas' : `Moldes de ${item.molde ?? 48} cuadros`}
          </p>
          {orden.hora_objetivo && (
            <p
              className={[
                'inline-block font-display text-lg rounded-full px-3 py-0.5 mt-1.5',
                tarde ? 'bg-sa-green-deep text-sa-cream' : 'bg-sa-green/10 text-sa-green-deep',
              ].join(' ')}
            >
              {tarde ? 'Se pasó de las ' : 'Para las '}
              {horaEn12h(orden.hora_objetivo)}
            </p>
          )}
          <p className="font-body text-sm text-sa-green-ink/50 mt-1">
            Orden #{orden.folio}
            {orden.nota ? ` · ${orden.nota}` : ''}
          </p>
        </div>
      </div>
      <Masas item={item} ocupado={ocupado} onApuntar={onApuntarMasas} />
      <PanesHechos item={item} ocupado={ocupado} onMarcar={onMarcar} />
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
        <b>Cómo se usa:</b> ① escribe cuántas masas te quedan (toca el número). ② Cada vez que termines un molde, toca
        «+ Hice 1 molde»: gerencia y empaque lo ven al momento. Si queda una masa o ninguna, el recuadro se pone en
        carmín: hay que amasar.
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

/** La confirmación grande de abajo: «Guardado: Fiesta, quedan 2 masas». */
export function Hecho({ texto }: { texto: string }) {
  return (
    <div className="fixed left-1/2 -translate-x-1/2 bottom-8 z-40 bg-sa-mint text-white rounded-sa-lg shadow-sa px-8 py-4 flex items-center gap-4 max-w-[90vw]">
      <span className="font-display text-4xl leading-none">✓</span>
      <p className="font-display text-2xl leading-tight">{texto}</p>
    </div>
  )
}