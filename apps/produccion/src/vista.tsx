import { useState, type ReactNode } from 'react'
import {
  diasHasta,
  horaEn12h,
  minutosDeHora,
  type OrdenDeProduccion,
  type ItemDeProduccion,
} from '@lily/supabase'
import { urlDeFoto } from '@lily/utils'

/**
 * Lo que se PINTA en la mesa de producción (la **P** del camino C → P → H → E).
 *
 * Vive aparte de `App.tsx` por una razón práctica: `App` abre el cliente de
 * Supabase al cargarse, así que la pantalla solo se podía revisar en la tienda.
 * Esto se monta con datos de mentira y se mira en un navegador
 * (`mirar/produccion.html`) — que es como salieron los defectos que nadie vio
 * leyendo el código (§4).
 *
 * 15/12/26 — La casa rediseñó esta pantalla (videos). Vuelve a ser **por lo que
 * se manda a hacer**, no por catálogo:
 *
 *   • Arriba, UNA cuenta de masas para todos los panes, que se **teclea/suma a
 *     mano** (48 = 1 masa, 24 = ½ masa; el descuento ya no es automático).
 *   • En blanco cuando no hay nada mandado a producir: cada pan **aparece al
 *     mandarlo** y **desaparece al terminarlo**.
 *   • Cada tarjeta dice en grande el **tamaño pedido** —Grande (48) o Chica
 *     (24), separados— con «van X de Y · faltan Z», y botones Hice 1 / +2 / +5
 *     / +10. Sin la columna de encargos por hora de la derecha.
 *
 * Aquí **no** entra nada al inventario: un molde armado es masa, no es pan. El
 * inventario sube cuando el pan SALE del horno.
 */

/**
 * Teclado grande para escribir cuántas masas hay.
 *
 * La mesa la usan personas de 45 años para arriba con las manos en la masa:
 * números de 80 px, una pregunta en grande y dos botones claros. Antes se
 * escribía con `window.prompt`, que en la táctil sacaba el teclado de Windows
 * (o nada).
 */
export function TecladoDeMasas({
  valor,
  onGuardar,
  onCerrar,
}: {
  valor: number | null
  onGuardar: (masas: number | null) => void
  onCerrar: () => void
}) {
  const [texto, setTexto] = useState(valor === null ? '' : String(valor))
  // El primer número que se toca REEMPLAZA al que estaba: quien ve «3» y toca
  // «5» quiere decir cinco, no treinta y cinco.
  const [nuevo, setNuevo] = useState(true)
  const tecla = 'h-20 rounded-sa-lg font-display text-4xl active:scale-95 transition-transform'
  function poner(d: string) {
    setTexto((t) => (nuevo || t === '0' ? d : t.length >= 3 ? t : t + d))
    setNuevo(false)
  }

  return (
    <div className="fixed inset-0 z-50 bg-sa-green-ink/60 grid place-items-center p-4" onClick={onCerrar}>
      <div className="bg-sa-cream-soft rounded-sa-lg shadow-sa w-full max-w-md p-7" onClick={(e) => e.stopPropagation()}>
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
 * ① La masa de la mesa, UNA para todos los panes, hasta arriba.
 *
 * La masa de hojaldra es la misma para todos los sabores (el sabor es el
 * relleno). Se **teclea y se suma a mano**: 48 = 1 masa, 24 = ½ masa. Ya no se
 * descuenta sola al marcar un molde (lo pidió la casa, 15/12): una masa no
 * rinde siempre los mismos moldes, así que la cuenta de verdad la lleva quien
 * amasa. Sin apuntar se lee **«—»** y no «0» (§4). En carmín cuando queda una o
 * ninguna: el aviso de «hay que amasar».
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
        'rounded-sa-lg border-2 p-4 grid gap-4 items-center grid-cols-1 lg:grid-cols-[minmax(14rem,1fr)_minmax(0,1.3fr)]',
        alerta ? 'border-sa-green-deep bg-sa-green-deep/[0.06]' : sinDato ? 'border-dashed border-sa-banana bg-sa-cream-soft' : 'border-sa-banana bg-sa-cream-soft',
      ].join(' ')}
    >
      <div>
        <p className={['font-display text-3xl leading-tight', alerta ? 'text-sa-green-deep' : 'text-sa-green-ink'].join(' ')}>
          Masas para todos los panes
        </p>
        <p className="font-body text-base text-sa-green-ink/70 mt-1 leading-snug">
          La teclea quien amasa. <b>48 = 1 masa · 24 = ½ masa.</b>
        </p>
      </div>
      <div className="flex items-center gap-3">
        <button disabled={ocupado || sinDato || masas! <= 0} onClick={() => onApuntar(masas! - 1)} className={boton}>
          <span className="font-display text-4xl leading-none">−</span>
          <span className="font-body text-sm font-semibold mt-1">Se acabó una</span>
        </button>
        <button
          disabled={ocupado}
          onClick={() => setTeclado(true)}
          className="flex-1 min-w-0 text-center rounded-sa-lg py-1 hover:bg-white/60 disabled:opacity-50"
        >
          <span className={['block font-display text-7xl leading-none tabular-nums', sinDato ? 'text-sa-green-ink/35' : color].join(' ')}>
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

/** Un renglón de una orden que la mesa todavía tiene que armar. */
export interface Pendiente {
  orden: OrdenDeProduccion
  item: ItemDeProduccion
}

/**
 * Lo que hay que producir AHORA: un renglón por lo que gerencia mandó y la mesa
 * todavía no termina. Sale de las órdenes, no del catálogo — por eso la
 * pantalla está en blanco cuando no hay nada mandado.
 *
 * Se queda con lo de hoy (o lo que se pasó de días anteriores y sigue abierto),
 * sin lo cancelado ni lo ya armado completo (eso «desaparece al terminarlo»).
 * Un molde de 48 y uno de 24 del mismo sabor son dos renglones distintos: se
 * ven separados, como pidió la casa.
 */
export function pendientesDeProducir(ordenes: OrdenDeProduccion[], ahora = new Date()): Pendiente[] {
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
  const lista: Pendiente[] = []
  for (const o of ordenes) {
    if (o.estado === 'cancelada') continue
    const dias = diasHasta(o.fecha, ahora)
    if (dias > 0) continue // de mañana todavía no
    for (const item of o.items) {
      if (item.unidad !== 'molde' && item.unidad !== 'pieza') continue
      // Ya armado completo: desaparece (lo que sigue es cosa del horno).
      if (item.armados >= item.moldes) continue
      lista.push({ orden: o, item })
    }
  }
  // Primero lo que se pasó de su hora, luego por hora, luego por sabor. El
  // orden NO depende de «van X»: un renglón que brinca bajo el dedo hace que el
  // siguiente toque caiga en otro pan.
  const rango = (p: Pendiente): [number, number] => {
    const min = minutosDeHora(p.orden.hora_objetivo)
    const tarde = min !== null && ahoraMin > min
    return [tarde ? 0 : 1, min ?? 9999]
  }
  return lista
    .map((p) => ({ p, r: rango(p) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.p.item.sabor.localeCompare(b.p.item.sabor, 'es'))
    .map((x) => x.p)
}

/** Lo que ya se armó completo hoy: para el cajón de «Terminados», por si hay que deshacer. */
export function terminadosDeHoy(ordenes: OrdenDeProduccion[], ahora = new Date()): Pendiente[] {
  const lista: Pendiente[] = []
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

/** Cómo se lee el tamaño de un renglón: Grande (48) / Chica (24) / Por pieza. */
export function tamanoDelItem(item: ItemDeProduccion): string {
  if (item.unidad === 'pieza') return 'Por pieza'
  return item.molde === 24 ? 'Chica · 24' : 'Grande · 48'
}

/**
 * Una tarjeta de producción: un sabor, un tamaño, y «van X de Y · faltan Z»
 * con botones grandes. Es lo que la mesa toca con las manos en la masa.
 */
export function TarjetaDeProduccion({
  pendiente,
  ahora,
  ocupado,
  onMarcar,
}: {
  pendiente: Pendiente
  ahora: Date
  ocupado: boolean
  onMarcar: (item: ItemDeProduccion, total: number) => void
}) {
  const { orden, item } = pendiente
  const foto = urlDeFoto(item.imagen_url, import.meta.env.BASE_URL)
  const falta = Math.max(0, item.moldes - item.armados)
  // «Quitar» baja hasta 0: en el modelo nuevo marcar es producir (y mueve
  // inventario), así que bajar un molde es corregir, no algo imposible.
  const piso = 0
  const pct = item.moldes > 0 ? Math.min(100, Math.round((item.armados / item.moldes) * 100)) : 0
  const min = minutosDeHora(orden.hora_objetivo)
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
  const tarde = min !== null && ahoraMin > min
  const esPieza = item.unidad === 'pieza'
  const unidad = esPieza ? 'pieza' : 'molde'
  const tam = tamanoDelItem(item)
  // «+N»: sube el TOTAL, topado en lo pedido. armarMoldes recibe el total.
  const marcar = (delta: number) => onMarcar(item, Math.min(item.moldes, item.armados + delta))

  return (
    <div
      className={[
        'rounded-sa-lg border-2 p-4',
        tarde ? 'bg-white border-sa-green-deep' : 'bg-white border-sa-green/30',
      ].join(' ')}
    >
      <div className="flex items-start gap-3">
        {foto && <img src={foto} alt="" className="w-12 h-12 object-contain shrink-0 mt-0.5" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="font-display text-4xl leading-none text-sa-green-ink">{item.sabor}</p>
            <span
              className={[
                'font-display text-xl rounded-full px-3 py-0.5',
                esPieza ? 'bg-sa-banana/25 text-[#8a5a22]' : item.molde === 24 ? 'bg-sa-mint/20 text-sa-green-deep' : 'bg-sa-green/12 text-sa-green-deep',
              ].join(' ')}
            >
              {tam}
            </span>
          </div>
          <p className="font-body text-base text-sa-green-ink/55 mt-1">
            Orden #{orden.folio}
            {orden.hora_objetivo ? ` · ${tarde ? 'se pasó de las' : 'para las'} ${horaEn12h(orden.hora_objetivo)}` : ''}
          </p>
        </div>
        <p className="text-right shrink-0">
          <span className="font-display text-5xl leading-none tabular-nums text-sa-green-ink">{item.armados}</span>
          <span className="font-display text-2xl text-sa-green-ink/45"> de {item.moldes}</span>
          <span className="block font-body text-base text-sa-green-deep font-semibold mt-0.5">
            faltan {falta} {unidad}{falta === 1 ? '' : 's'}
          </span>
        </p>
      </div>

      <div className="h-2.5 rounded-full bg-sa-green-ink/10 overflow-hidden mt-3">
        <div className="h-full bg-sa-green transition-all" style={{ width: `${pct}%` }} />
      </div>

      <div className="grid grid-cols-4 gap-2 mt-3">
        <button
          disabled={ocupado}
          onClick={() => marcar(1)}
          className="h-16 rounded-sa-lg bg-sa-green text-sa-cream font-display text-2xl active:scale-95 transition-transform disabled:opacity-40"
        >
          Hice 1
        </button>
        {[2, 5, 10].map((d) => (
          <button
            key={d}
            disabled={ocupado}
            onClick={() => marcar(d)}
            className="h-16 rounded-sa-lg border-2 border-sa-green/40 text-sa-green-deep font-display text-2xl active:scale-95 transition-transform disabled:opacity-40"
          >
            +{d}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3 mt-2">
        <button
          disabled={ocupado || falta === 0}
          onClick={() => onMarcar(item, item.moldes)}
          className="font-body text-base text-sa-green-deep underline decoration-dotted px-2 py-1 disabled:opacity-30"
        >
          Terminé {esPieza ? 'todas' : 'todos'}
        </button>
        <button
          disabled={ocupado || item.armados <= piso}
          onClick={() => onMarcar(item, Math.max(piso, item.armados - 1))}
          className="font-body text-sm text-sa-green-ink/55 underline decoration-dotted px-2 py-1 disabled:hidden"
        >
          Me equivoqué, quitar 1
        </button>
      </div>
    </div>
  )
}

/** Toda la mesa: las masas arriba y las tarjetas de lo que hay que producir. */
export function Mesa({
  ordenes,
  masas,
  ahora = new Date(),
  ocupado,
  onMasas,
  onMarcar,
}: {
  ordenes: OrdenDeProduccion[]
  /** La cuenta única de masas (`null` = nadie la ha apuntado). */
  masas: number | null
  ahora?: Date
  /** El id del renglón (o «Masa») que se está guardando. */
  ocupado: string | null
  onMasas: (masas: number | null) => void
  onMarcar: (item: ItemDeProduccion, total: number) => void
}) {
  const [verTerminados, setVerTerminados] = useState(false)
  const pendientes = pendientesDeProducir(ordenes, ahora)
  const terminados = terminadosDeHoy(ordenes, ahora)

  return (
    <div className="h-full min-h-0 overflow-y-auto pr-1 space-y-3 max-w-5xl mx-auto">
      <MasaDeLaMesa masas={masas} ocupado={ocupado === 'Masa'} onApuntar={onMasas} />

      {pendientes.length === 0 ? (
        <div className="text-center py-20">
          <p className="font-display text-4xl text-sa-green-ink/70">Nada que producir por ahora</p>
          <p className="font-body text-xl text-sa-green-ink/50 mt-2">
            Cuando la caja o gerencia manden algo a hacer, aparece aquí.
          </p>
        </div>
      ) : (
        pendientes.map(({ orden, item }) => (
          <TarjetaDeProduccion
            key={item.id}
            pendiente={{ orden, item }}
            ahora={ahora}
            ocupado={ocupado === item.id}
            onMarcar={onMarcar}
          />
        ))
      )}

      {terminados.length > 0 && (
        <div className="pt-2">
          <button
            onClick={() => setVerTerminados((v) => !v)}
            className="w-full h-14 rounded-sa-lg border-2 border-dashed border-sa-green-ink/20 font-display text-xl text-sa-green-ink/55 hover:bg-white"
          >
            {verTerminados ? 'Esconder los terminados' : `Terminados hoy · ${terminados.length}`}
          </button>
          {verTerminados && (
            <div className="space-y-2 mt-3">
              {terminados.map(({ orden, item }) => {
                const piso = 0
                return (
                  <div key={item.id} className="rounded-sa-lg border-2 border-sa-mint/30 bg-sa-mint/[0.05] p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-display text-2xl text-sa-green-ink leading-tight">
                        {item.sabor} <span className="text-sa-green-ink/45">· {tamanoDelItem(item)}</span>
                      </p>
                      <p className="font-body text-sm text-sa-mint font-semibold">✓ Terminado · {item.moldes} · orden #{orden.folio}</p>
                    </div>
                    <button
                      disabled={ocupado === item.id || item.armados <= piso}
                      onClick={() => onMarcar(item, Math.max(piso, item.armados - 1))}
                      className="shrink-0 font-body text-sm text-sa-green-ink/55 underline decoration-dotted px-2 py-1 disabled:opacity-30"
                    >
                      Me equivoqué, quitar 1
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * La cabecera y el marco de la pantalla. Delgada a propósito (lo pidió la casa,
 * 15/12): nombre de la estación, fecha y un reloj chico en la esquina. Las
 * cuentas de «moldes hoy / en el horno» se quitaron; lo único que importa
 * arriba es la masa, y esa vive en el cuerpo. Aparte para poder mirarla con
 * datos de mentira.
 */
export function Pantalla({
  empleado,
  ahora,
  error,
  onSalir,
  children,
}: {
  empleado: { nombre: string }
  ahora: Date
  error: string | null
  onSalir: () => void
  children: ReactNode
}) {
  const fechaCruda = ahora.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
  // Solo la primera letra en mayúscula: `capitalize` de CSS pondría «20 De
  // Octubre». Debe leerse «Martes, 20 de octubre».
  const fecha = fechaCruda.charAt(0).toUpperCase() + fechaCruda.slice(1)
  const reloj = ahora.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })

  return (
    <div className="h-screen flex flex-col bg-sa-cream-paper text-sa-green-ink">
      <header className="bg-sa-green-deep text-sa-cream px-4 md:px-8 py-3 flex items-center gap-x-5 gap-y-2 shrink-0">
        <img src={`${import.meta.env.BASE_URL}logo-negativo.png`} alt="Hojaldras Lily" className="h-10 md:h-12 w-auto" />
        <div className="flex-1 min-w-0">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-sa-banana">Producción</p>
          <h1 className="font-display text-2xl md:text-3xl leading-none mt-0.5">{fecha}</h1>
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
        <p className="mx-4 md:mx-8 mt-3 font-body text-lg bg-sa-strawberry/15 border-l-4 border-sa-strawberry rounded-sa px-4 py-3">{error}</p>
      )}
      <main className="flex-1 min-h-0 px-4 md:px-8 py-4">{children}</main>
    </div>
  )
}

/** La confirmación grande de abajo: «Jamón y Queso: van 3 de 6». */
export function Hecho({ texto }: { texto: string }) {
  return (
    <div className="fixed left-1/2 -translate-x-1/2 bottom-8 z-40 bg-sa-mint text-white rounded-sa-lg shadow-sa px-8 py-4 flex items-center gap-4 max-w-[90vw]">
      <span className="font-display text-4xl leading-none">✓</span>
      <p className="font-display text-2xl leading-tight">{texto}</p>
    </div>
  )
}
