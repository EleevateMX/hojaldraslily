import { useState, type ReactNode } from 'react'
import {
  diasHasta,
  horaEn12h,
  minutosDeHora,
  llaveDeSabor,
  loQueHayQueEmpacarPorHora,
  partirNombreDeVenta,
  NOTA_DE_LA_MESA,
  MASA,
  type OrdenDeProduccion,
  type ItemDeProduccion,
  type Encargo,
  type Molde,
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
 * 14/12/26 — La casa pidió que producción funcione **sin esperar órdenes de
 * gerencia**: la mesa hace pan todos los días, y lo que faltaba era saber
 * cuántas masas hay y qué se está haciendo. Así que la pantalla muestra
 * SIEMPRE todos los panes del menú, con dos pasos grandes y escritos para
 * personas de 45+:
 *
 *   ① Arriba, UNA cuenta de masas para todos los panes (la masa es la misma;
 *      el sabor es el relleno)  (− Se acabó una · número · + Llegó una)
 *   ② En cada pan, Producción de panes  (+ Hice 1 molde, que gasta una masa)
 *
 * Si gerencia mandó a hacer algo, aparece como meta («Gerencia pidió 6 para
 * las 12 · van 4») y esos panes suben arriba. Lo que se marca aquí lo ven al
 * momento el Horno, gerencia y empaque.
 */

/** Un pan del catálogo: lo que la mesa puede hacer aunque nadie lo haya pedido. */
export interface PanDelCatalogo {
  sabor: string
  imagen_url: string | null
  categoria: string
}

/**
 * Teclado grande para escribir cuántas masas hay.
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
        <p className="font-display text-3xl text-sa-green-ink text-center mt-1">¿Cuántas masas tienes?</p>
        <p className="font-display text-7xl text-center text-[#8a5a22] my-5 h-20 tabular-nums">{texto === '' ? '—' : texto}</p>
        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} onClick={() => poner(d)} className={`${tecla} bg-white text-sa-green-ink border-2 border-sa-banana/40`}>
              {d}
            </button>
          ))}
          <button
            onClick={() => {
              setTexto('')
              setNuevo(false)
            }}
            className={`${tecla} bg-sa-cream-warm text-sa-green-ink text-2xl`}
          >
            Borrar
          </button>
          <button onClick={() => poner('0')} className={`${tecla} bg-white text-sa-green-ink border-2 border-sa-banana/40`}>
            0
          </button>
          <button
            onClick={() => {
              setTexto((t) => t.slice(0, -1))
              setNuevo(false)
            }}
            className={`${tecla} bg-sa-cream-warm text-sa-green-ink`}
            aria-label="Quitar el último número"
          >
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
 * ① Las masas que tiene la mesa (una cuenta para todos los panes).
 *
 * Las **teclea producción** y se quedan de un día para otro (lo decidió la
 * casa). Cada «+ Hice 1 molde», del pan que sea, gasta una sola. Sin apuntar se lee **«—»** y no
 * «0» (§4): la ausencia de un dato no es un cero.
 *
 * Se pone en carmín cuando queda **una o ninguna**: es el aviso de «hay que
 * amasar» antes de quedarse parados.
 */
export function Masas({
  sabor,
  masas,
  ocupado,
  onApuntar,
}: {
  sabor: string
  masas: number | null
  ocupado: boolean
  onApuntar: (masas: number | null) => void
}) {
  const [teclado, setTeclado] = useState(false)
  const sinDato = masas === null
  const alerta = !sinDato && masas! <= 1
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
        alerta ? 'border-sa-green-deep bg-sa-green-deep/[0.06]' : sinDato ? 'border-dashed border-sa-banana bg-sa-cream-soft' : 'border-sa-banana bg-sa-cream-soft',
      ].join(' ')}
    >
      <p className={['font-display text-xl leading-tight', alerta ? 'text-sa-green-deep' : 'text-sa-green-ink'].join(' ')}>
        ① Aquí pones las masas que tienes
      </p>
      <div className="flex items-center gap-3 mt-2">
        <button disabled={ocupado || sinDato || masas! <= 0} onClick={() => onApuntar(masas! - 1)} className={boton}>
          <span className="font-display text-4xl leading-none">−</span>
          <span className="font-body text-sm font-semibold mt-1">Se acabó una</span>
        </button>
        <button
          disabled={ocupado}
          onClick={() => setTeclado(true)}
          className="flex-1 min-w-0 text-center rounded-sa-lg py-1 hover:bg-white/60 disabled:opacity-50"
        >
          <span className={['block font-display text-6xl leading-none tabular-nums', sinDato ? 'text-sa-green-ink/35' : color].join(' ')}>
            {sinDato ? '—' : masas}
          </span>
          <span className={['block font-body text-base font-semibold mt-1', sinDato ? 'text-sa-green-ink/60' : color].join(' ')}>
            {sinDato
              ? 'Toca aquí para escribir'
              : alerta
                ? masas === 0
                  ? '¡Ya no hay masa! Hay que amasar'
                  : '¡Queda 1! Hay que amasar'
                : 'masas'}
          </span>
        </button>
        <button disabled={ocupado} onClick={() => onApuntar((masas ?? 0) + 1)} className={boton}>
          <span className="font-display text-4xl leading-none">+</span>
          <span className="font-body text-sm font-semibold mt-1">Llegó una</span>
        </button>
      </div>
      {teclado && (
        <TecladoDeMasas
          sabor={sabor}
          valor={masas}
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
 * ① La masa de la mesa, UNA para todos los panes, arriba de todo.
 *
 * La casa lo corrigió el 14/12/26: la masa de hojaldra es la misma para
 * todos los sabores (el sabor es el relleno), así que no se cuenta por pan.
 * Va hasta arriba y a lo ancho porque es lo primero que se apunta al llegar,
 * y cada «+ Hice 1 molde» de abajo, del pan que sea, la baja en uno.
 */
export function MasaDeLaMesa({
  masas,
  ocupado,
  onApuntar,
}: {
  masas: number | null
  ocupado: boolean
  onApuntar: (masas: number | null) => void
}) {
  return (
    <div className="rounded-sa-lg bg-white border-2 border-sa-banana/50 p-4 grid gap-4 items-center grid-cols-1 lg:grid-cols-[minmax(16rem,1fr)_minmax(0,1.6fr)]">
      <div>
        <p className="font-display text-3xl text-sa-green-ink leading-tight">Masas para todos los panes</p>
        <p className="font-body text-lg text-sa-green-ink/70 mt-1 leading-snug">
          La masa es la misma para todos. Cada molde que hagas abajo, del pan que sea, gasta 1.
        </p>
      </div>
      <Masas sabor="Masa · para todos los panes" masas={masas} ocupado={ocupado} onApuntar={onApuntar} />
    </div>
  )
}

/** Lo que pasó hoy con un pan, juntando todas sus órdenes (las de gerencia y las de la mesa). */
export interface DiaDelPan {
  /** Moldes armados hoy (cualquier orden). */
  hechos: number
  enHorno: number
  salieron: number
  /** Moldes que se pueden quitar: armados que todavía no entran al horno. */
  quitables: number
  /** Lo que gerencia pidió (sin la orden de la mesa), de hoy y lo que se quedó abierto. */
  pedido: { moldes: number; armados: number; hora: string | null; folios: number[] } | null
}

/** Junta, por sabor, lo de hoy. Lo de mañana todavía no cuenta. */
export function diaDeLosPanes(ordenes: OrdenDeProduccion[], ahora = new Date()): Map<string, DiaDelPan> {
  const m = new Map<string, DiaDelPan>()
  for (const o of ordenes) {
    const dias = diasHasta(o.fecha, ahora)
    if (o.estado === 'cancelada' || dias > 0) continue
    // De días anteriores solo lo que sigue abierto: lo terminado ayer no es de hoy.
    if (dias < 0 && o.estado === 'terminada') continue
    const deGerencia = o.nota !== NOTA_DE_LA_MESA
    for (const i of o.items) {
      if (i.unidad !== 'molde') continue
      const k = llaveDeSabor(i.sabor)
      const d = m.get(k) ?? { hechos: 0, enHorno: 0, salieron: 0, quitables: 0, pedido: null }
      d.hechos += dias === 0 || o.estado !== 'terminada' ? i.armados : 0
      d.enHorno += i.enHorno
      d.salieron += i.horneados
      d.quitables += Math.max(0, i.armados - i.enHorno - i.horneados)
      if (deGerencia && o.estado !== 'terminada') {
        const p = d.pedido ?? { moldes: 0, armados: 0, hora: null, folios: [] }
        p.moldes += i.moldes
        p.armados += Math.min(i.armados, i.moldes)
        if (o.hora_objetivo) {
          const actual = minutosDeHora(p.hora)
          const esta = minutosDeHora(o.hora_objetivo)
          if (actual === null || (esta !== null && esta < actual)) p.hora = o.hora_objetivo
        }
        if (!p.folios.includes(o.folio)) p.folios.push(o.folio)
        d.pedido = p
      }
      m.set(k, d)
    }
  }
  return m
}

/**
 * Un pan de la mesa: quién es y, al lado, los dos pasos.
 *
 * ② **Producción de panes**: «+ Hice 1 molde» abona a lo que gerencia pidió o,
 * si no pidió nada, se apunta solo como «Lo hizo la mesa». Gasta una masa.
 * El molde de 48 es el de siempre (va grande); el de 24 va al lado, más chico.
 */
export function PanDeLaMesa({
  pan,
  dia,
  ahora,
  ocupado,
  onHice,
  onQuitar,
}: {
  pan: PanDelCatalogo
  dia: DiaDelPan | undefined
  ahora: Date
  ocupado: boolean
  onHice: (molde: Molde) => void
  onQuitar: () => void
}) {
  const foto = urlDeFoto(pan.imagen_url, import.meta.env.BASE_URL)
  const hechos = dia?.hechos ?? 0
  const pedido = dia?.pedido ?? null
  const faltaPedido = pedido ? Math.max(0, pedido.moldes - pedido.armados) : 0
  const min = minutosDeHora(pedido?.hora ?? null)
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
  const tarde = faltaPedido > 0 && min !== null && ahoraMin > min
  const pct = pedido && pedido.moldes > 0 ? Math.min(100, Math.round((pedido.armados / pedido.moldes) * 100)) : 0

  return (
    <div
      className={[
        'rounded-sa-lg border-2 p-4 grid gap-4 items-stretch',
        'grid-cols-1 lg:grid-cols-[minmax(16rem,1fr)_minmax(0,1.6fr)]',
        tarde ? 'bg-white border-sa-green-deep/50' : faltaPedido > 0 ? 'bg-white border-sa-green/30' : 'bg-white border-sa-green-ink/[0.08]',
      ].join(' ')}
    >
      <div className="flex items-center gap-4 min-w-0">
        {foto ? (
          <img src={foto} alt="" className="w-20 h-20 object-contain shrink-0" />
        ) : (
          <div className="w-20 h-20 rounded-sa bg-sa-cream-warm shrink-0" />
        )}
        <div className="min-w-0">
          <p className="font-display text-3xl leading-tight text-sa-green-ink">{pan.sabor}</p>
          {pedido && faltaPedido > 0 ? (
            <p
              className={[
                'inline-block font-display text-lg rounded-full px-3 py-0.5 mt-1.5',
                tarde ? 'bg-sa-green-deep text-sa-cream' : 'bg-sa-green/10 text-sa-green-deep',
              ].join(' ')}
            >
              Gerencia pidió {pedido.moldes}
              {pedido.hora ? ` ${tarde ? '· se pasó de las' : 'para las'} ${horaEn12h(pedido.hora)}` : ''}
            </p>
          ) : (
            <p className="font-body text-base text-sa-green-ink/55 mt-1">{pan.categoria}</p>
          )}
          {(dia?.enHorno ?? 0) + (dia?.salieron ?? 0) > 0 && (
            <p className="font-body text-sm text-sa-green-ink/60 mt-1">
              {dia!.enHorno > 0 && `${dia!.enHorno} en el horno`}
              {dia!.enHorno > 0 && dia!.salieron > 0 && ' · '}
              {dia!.salieron > 0 && `${dia!.salieron} ya ${dia!.salieron === 1 ? 'salió' : 'salieron'}`}
            </p>
          )}
        </div>
      </div>

      <div className="rounded-sa-lg border-2 p-3 h-full border-sa-green/25 bg-white">
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-display text-xl leading-tight text-sa-green-ink">② Producción de panes · {pan.sabor}</p>
          <p className="font-body text-base text-sa-green-ink/70">
            Hoy llevas{' '}
            <b className="font-display text-3xl text-sa-green-ink tabular-nums">{hechos}</b> molde{hechos === 1 ? '' : 's'}
          </p>
        </div>
        {pedido && pedido.moldes > 0 && (
          <div className="mt-1.5">
            <div className="h-2.5 rounded-full bg-sa-green-ink/10 overflow-hidden">
              <div className={['h-full transition-all', faltaPedido === 0 ? 'bg-sa-mint' : 'bg-sa-green'].join(' ')} style={{ width: `${pct}%` }} />
            </div>
            <p className="font-body text-sm text-sa-green-ink/65 mt-1">
              {faltaPedido === 0
                ? `✓ Ya está lo que pidió gerencia (${pedido.moldes})`
                : `De lo que pidió gerencia van ${pedido.armados} de ${pedido.moldes} · faltan ${faltaPedido}`}
            </p>
          </div>
        )}
        <div className="grid grid-cols-[1fr_auto] gap-2 mt-2.5">
          <button
            disabled={ocupado}
            onClick={() => onHice(48)}
            className="h-16 rounded-sa-lg bg-sa-green text-sa-cream font-display text-2xl active:scale-95 transition-transform disabled:opacity-40"
          >
            + Hice 1 molde
          </button>
          <button
            disabled={ocupado}
            onClick={() => onHice(24)}
            className="h-16 px-4 rounded-sa-lg border-2 border-sa-green/40 text-sa-green-deep font-display text-lg leading-tight active:scale-95 transition-transform disabled:opacity-40"
          >
            + 1 de 24
          </button>
        </div>
        <div className="flex items-center justify-between gap-3 mt-1.5">
          <p className="font-body text-sm text-sa-green-ink/55">Molde de 48 · cada molde gasta 1 masa</p>
          <button
            disabled={ocupado || (dia?.quitables ?? 0) === 0}
            onClick={onQuitar}
            className="shrink-0 font-body text-sm text-sa-green-ink/55 underline decoration-dotted px-2 py-1 disabled:hidden"
          >
            Me equivoqué, quitar 1
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Lo que gerencia pidió por PIEZA (roscas, panes, galletas): no sale de un
 * molde ni lleva masas de la mesa, así que va en su propio renglón, con los
 * mismos botones grandes.
 */
export function PiezaPedida({
  item,
  orden,
  ocupado,
  onMarcar,
}: {
  item: ItemDeProduccion
  orden: OrdenDeProduccion
  ocupado: boolean
  onMarcar: (armados: number) => void
}) {
  const foto = urlDeFoto(item.imagen_url, import.meta.env.BASE_URL)
  const falta = Math.max(0, item.moldes - item.armados)
  const listo = falta === 0
  const piso = item.enHorno + item.horneados
  const pct = item.moldes > 0 ? Math.min(100, Math.round((item.armados / item.moldes) * 100)) : 0
  return (
    <div className={['rounded-sa-lg border-2 p-4 grid gap-4 items-center grid-cols-1 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,1.3fr)]', listo ? 'bg-sa-mint/[0.05] border-sa-mint/30' : 'bg-white border-sa-green-ink/[0.08]'].join(' ')}>
      <div className="flex items-center gap-4 min-w-0">
        {foto ? <img src={foto} alt="" className="w-20 h-20 object-contain shrink-0" /> : <div className="w-20 h-20 rounded-sa bg-sa-cream-warm shrink-0" />}
        <div className="min-w-0">
          <p className="font-display text-3xl leading-tight text-sa-green-ink">{item.sabor}</p>
          <p className="font-body text-base text-sa-green-ink/60">
            Por piezas · Orden #{orden.folio}
            {orden.hora_objetivo ? ` · para las ${horaEn12h(orden.hora_objetivo)}` : ''}
          </p>
        </div>
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <p className="font-display text-xl text-sa-green-ink">Producción de panes</p>
          <p className="font-display text-3xl tabular-nums text-sa-green-ink">
            {item.armados}
            <span className="text-xl text-sa-green-ink/45"> de {item.moldes} piezas</span>
          </p>
        </div>
        <div className="h-2.5 rounded-full bg-sa-green-ink/10 overflow-hidden mt-1">
          <div className={['h-full', listo ? 'bg-sa-mint' : 'bg-sa-green'].join(' ')} style={{ width: `${pct}%` }} />
        </div>
        {listo ? (
          <p className="font-display text-2xl text-sa-mint mt-3 text-center">✓ Terminado</p>
        ) : (
          <div className="grid grid-cols-[1fr_auto] gap-2 mt-2.5">
            <button disabled={ocupado} onClick={() => onMarcar(item.armados + 1)} className="h-16 rounded-sa-lg bg-sa-green text-sa-cream font-display text-2xl active:scale-95 transition-transform disabled:opacity-40">
              + Hice 1 pieza
            </button>
            <button disabled={ocupado} onClick={() => onMarcar(item.moldes)} className="h-16 px-5 rounded-sa-lg bg-sa-green-deep text-sa-cream font-display text-xl active:scale-95 transition-transform disabled:opacity-40">
              Terminé todas
            </button>
          </div>
        )}
        <div className="text-right mt-1">
          <button
            disabled={ocupado || item.armados <= piso}
            onClick={() => onMarcar(Math.max(piso, item.armados - 1))}
            className="font-body text-sm text-sa-green-ink/55 underline decoration-dotted px-2 py-1 disabled:hidden"
          >
            Me equivoqué, quitar 1
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Lo encargado para HOY, por hora y por producto: «¿qué hay que tener antes
 * de las 12? — diez de jamón y queso y cinco Fiesta». Una hora que ya quedó
 * toda empacada se queda con su palomita, apagada.
 */
export function ParaQueHora({ encargos, ahora = new Date() }: { encargos: Encargo[]; ahora?: Date }) {
  const deHoy = encargos.filter((e) => e.fecha_entrega === null || diasHasta(e.fecha_entrega, ahora) <= 0)
  const todas = loQueHayQueEmpacarPorHora(deHoy)
  const pendientes = loQueHayQueEmpacarPorHora(deHoy.filter((e) => !e.empacado_at))
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
  const sigue = pendientes.find((p) => p.minutos === null || p.minutos + 59 >= ahoraMin)?.minutos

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
              <div key={f.minutos ?? 'sin-hora'} className={['border-l-4 pl-4 py-2', esSigue || paso ? 'border-sa-green' : 'border-sa-green-ink/15'].join(' ')}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className={['font-display text-2xl', hecha ? 'text-sa-green-ink/40' : esSigue || paso ? 'text-sa-green-deep' : 'text-sa-green-ink'].join(' ')}>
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
                        <span key={x.producto_id} className="bg-white border border-sa-banana/50 rounded-full px-2.5 py-0.5 font-body text-sm text-sa-green-ink">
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
      <p className="mt-5 font-body text-base text-sa-green-ink/75 bg-white rounded-sa px-4 py-3 border border-dashed border-sa-green-ink/20">
        <b>Cómo se usa:</b> ① Arriba pon cuántas masas hay (son para todos los panes; toca el número para escribirlo).
        ② Cada vez que termines un molde, toca <b>«+ Hice 1 molde»</b> en su pan: se descuenta una masa y gerencia y
        empaque lo ven al momento.
      </p>
    </aside>
  )
}

/**
 * Los panes en el orden en que importan: primero lo que gerencia pidió y
 * falta (por hora), luego el menú del día, y luego lo «Por encargo» que sí se
 * hizo hoy. Lo «Por encargo» sin movimiento va escondido detrás
 * de un botón: son seis panes que casi nunca se hacen y estorban a los seis
 * que se hacen diario.
 */
export function ordenarPanes(
  panes: PanDelCatalogo[],
  dias: Map<string, DiaDelPan>,
): { principales: PanDelCatalogo[]; otros: PanDelCatalogo[] } {
  const rango = (p: PanDelCatalogo) => {
    const d = dias.get(llaveDeSabor(p.sabor))
    const falta = d?.pedido ? d.pedido.moldes - d.pedido.armados : 0
    // El orden NO cambia al tocar «+ Hice 1 molde»: un renglón que brinca de
    // lugar bajo el dedo hace que el siguiente toque caiga en otro pan. Solo
    // sube lo que gerencia pidió, que pasa pocas veces al día.
    if (falta > 0) return [0, minutosDeHora(d!.pedido!.hora) ?? 9999]
    if (p.categoria === 'Menú del día') return [1, 0]
    if ((d?.hechos ?? 0) > 0 || p.categoria === 'Pedido de gerencia') return [2, 0]
    return [3, 0]
  }
  const conRango = panes.map((p) => ({ p, r: rango(p) }))
  conRango.sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.p.sabor.localeCompare(b.p.sabor, 'es'))
  return {
    principales: conRango.filter((x) => x.r[0] < 3).map((x) => x.p),
    otros: conRango.filter((x) => x.r[0] === 3).map((x) => x.p),
  }
}

/**
 * Junta el catálogo con lo que traen las órdenes: si gerencia pidió un sabor
 * que no está en el catálogo (escrito distinto, o pausado), igual aparece.
 */
export function panesDeLaMesa(catalogo: PanDelCatalogo[], ordenes: OrdenDeProduccion[], ahora = new Date()): PanDelCatalogo[] {
  const vistos = new Set(catalogo.map((p) => llaveDeSabor(p.sabor)))
  const extra: PanDelCatalogo[] = []
  for (const o of ordenes) {
    if (o.estado === 'cancelada' || diasHasta(o.fecha, ahora) > 0) continue
    for (const i of o.items) {
      const k = llaveDeSabor(i.sabor)
      if (i.unidad !== 'molde' || vistos.has(k)) continue
      vistos.add(k)
      extra.push({ sabor: i.sabor, imagen_url: i.imagen_url, categoria: 'Pedido de gerencia' })
    }
  }
  return [...catalogo, ...extra]
}

/** Toda la mesa: los panes a la izquierda y «para qué hora» a la derecha. */
export function Mesa({
  catalogo,
  ordenes,
  masas,
  encargos,
  ahora = new Date(),
  ocupado,
  onMasas,
  onHice,
  onQuitar,
  onMarcarPieza,
}: {
  catalogo: PanDelCatalogo[]
  ordenes: OrdenDeProduccion[]
  /** La cuenta única de masas (`null` = nadie la ha apuntado). */
  masas: number | null
  encargos: Encargo[]
  ahora?: Date
  /** El sabor (o el id de renglón de pieza, o «Masa») que se está guardando. */
  ocupado: string | null
  onMasas: (masas: number | null) => void
  onHice: (sabor: string, molde: Molde) => void
  onQuitar: (sabor: string) => void
  onMarcarPieza: (item: ItemDeProduccion, armados: number) => void
}) {
  const [verOtros, setVerOtros] = useState(false)
  const dias = diaDeLosPanes(ordenes, ahora)
  const { principales, otros } = ordenarPanes(panesDeLaMesa(catalogo, ordenes, ahora), dias)
  const piezas = ordenes
    .filter((o) => o.estado !== 'cancelada' && o.estado !== 'terminada' && diasHasta(o.fecha, ahora) <= 0)
    .flatMap((o) => o.items.filter((i) => i.unidad === 'pieza').map((i) => ({ o, i })))

  const fila = (p: PanDelCatalogo) => {
    const k = llaveDeSabor(p.sabor)
    return (
      <PanDeLaMesa
        key={k}
        pan={p}
        dia={dias.get(k)}
        ahora={ahora}
        ocupado={ocupado === p.sabor}
        onHice={(molde) => onHice(p.sabor, molde)}
        onQuitar={() => onQuitar(p.sabor)}
      />
    )
  }

  return (
    <div className="h-full grid gap-5 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_26rem] min-h-0">
      <section className="min-h-0 overflow-y-auto pr-1 space-y-3">
        <MasaDeLaMesa masas={masas} ocupado={ocupado === MASA} onApuntar={onMasas} />
        {principales.map(fila)}

        {piezas.length > 0 && (
          <>
            <h2 className="font-display text-2xl text-sa-green-ink pt-3">Pedidos por pieza</h2>
            {piezas.map(({ o, i }) => (
              <PiezaPedida key={i.id} item={i} orden={o} ocupado={ocupado === i.id} onMarcar={(n) => onMarcarPieza(i, n)} />
            ))}
          </>
        )}

        {otros.length > 0 && (
          <div className="pt-2">
            <button
              onClick={() => setVerOtros((v) => !v)}
              className="w-full h-16 rounded-sa-lg border-2 border-dashed border-sa-green-ink/25 font-display text-2xl text-sa-green-ink/70 hover:bg-white"
            >
              {verOtros ? 'Esconder los panes por encargo' : `Ver más panes (por encargo · ${otros.length})`}
            </button>
            {verOtros && <div className="space-y-3 mt-3">{otros.map(fila)}</div>}
          </div>
        )}

        {principales.length === 0 && otros.length === 0 && piezas.length === 0 && (
          <p className="font-body text-xl text-sa-green-ink/60 text-center py-16">No se encontró el catálogo de panes.</p>
        )}
      </section>
      <ParaQueHora encargos={encargos} ahora={ahora} />
    </div>
  )
}

/** Las cuentas de la cabecera. */
export function cuentasDeLaMesa(ordenes: OrdenDeProduccion[], masas: number | null, ahora = new Date()) {
  const dias = [...diaDeLosPanes(ordenes, ahora).values()]
  return {
    hechos: dias.reduce((s, d) => s + d.hechos, 0),
    faltaGerencia: dias.reduce((s, d) => s + (d.pedido ? Math.max(0, d.pedido.moldes - d.pedido.armados) : 0), 0),
    enHorno: dias.reduce((s, d) => s + d.enHorno, 0),
    /** `null` si nadie ha apuntado masas: se pinta «—», no «0». */
    masas,
  }
}

/** La cabecera y el marco de la pantalla. Aparte para poder mirarla con datos de mentira. */
export function Pantalla({
  empleado,
  ordenes,
  masas,
  ahora,
  error,
  onSalir,
  children,
}: {
  empleado: { nombre: string }
  ordenes: OrdenDeProduccion[]
  masas: number | null
  ahora: Date
  error: string | null
  onSalir: () => void
  children: ReactNode
}) {
  const c = cuentasDeLaMesa(ordenes, masas, ahora)
  const titular =
    c.faltaGerencia > 0
      ? `Gerencia pidió · faltan ${c.faltaGerencia} moldes`
      : c.hechos > 0
        ? `Hoy llevan ${c.hechos} molde${c.hechos === 1 ? '' : 's'}`
        : 'Buen día · ¿cuántas masas hay?'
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
          {cifra(c.hechos, 'moldes hoy')}
          {cifra(c.masas, 'masas hay')}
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
        <p className="mx-4 md:mx-8 mt-3 font-body text-lg bg-sa-strawberry/15 border-l-4 border-sa-strawberry rounded-sa px-4 py-3">{error}</p>
      )}
      <main className="flex-1 min-h-0 px-4 md:px-8 py-4">{children}</main>
    </div>
  )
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
