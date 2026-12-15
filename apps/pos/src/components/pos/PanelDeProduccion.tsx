import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  listarOrdenesDeProduccion,
  listarExistenciasPorMolde,
  listarEncargos,
  suscribirProduccion,
  mandarAProducir,
  minutosDeHora,
  horaEn12h,
  diasHasta,
  MOLDES,
  type Molde,
  type ExistenciaPorMolde,
  type Encargo,
  type OrdenDeProduccion,
  type ItemDeProduccion,
} from '@lily/supabase'
import { mensajeDeError, urlDeFoto, enMoldes, mxn } from '@lily/utils'
import { usePosStore } from '@/store/posStore'
import { sb } from '../../lib/sb'

/**
 * El puesto de mando de la caja.
 *
 * La caja no solo cobra: es donde está la dueña, y desde ahí tiene que ver
 * **las tres cosas que están pasando atrás** sin levantarse ni abrir otra
 * pantalla:
 *
 *   1. LO QUE SE HACE — qué está armando Producción y para cuándo (desde el
 *      rediseño del 15/12 ya no hay «horno»: el pan entra al inventario al
 *      armarse, así que esto reemplazó al viejo «En el horno»)
 *   2. ENCARGOS   — quién pasa hoy y si su caja ya está lista
 *
 * Y lo que se decide con eso: qué queda de cada sabor, y mandar a hacer más.
 *
 * Es UN botón y UN cajón, no cinco ventanas. El botón dice de un vistazo lo
 * único urgente —lo que se pasó de su hora, o un encargo de hoy sin empacar—
 * y el detalle está a un toque.
 *
 * Se abre ENCIMA de la caja y no es una ruta aparte a propósito: navegar a
 * otra página con un ticket a medias es la forma más fácil de perder una
 * venta.
 *
 * ## Todo se cuenta en MOLDES Y CUARTOS
 *
 * Nadie pregunta «¿cuántos cuadros de guayaba quedan?». Preguntan «¿cuánta
 * guayaba queda?» y la respuesta es «dos moldes y tres cuartos». Un cuarto de
 * molde es el paquete más chico que sale de él —de 48 salen los de 12, de 24
 * los de 6— así que contar en cuartos es contar en paquetes vendibles.
 */

/**
 * Cada 10 segundos.
 *
 * Lo pidió la casa así —«al sacarlo del horno se actualiza como a los 10s»— y
 * es el ritmo del mostrador: quien saca una charola grita «ya salió la
 * guayaba» y el cajero mira su pantalla ahí mismo. Con medio minuto, la caja
 * sigue diciendo que no hay pan mientras el pan está en la mesa, y el cajero
 * deja de creerle a la pantalla — que es el daño que no se arregla subiendo
 * el número después.
 */
const REFRESCO_MS = 10000

/**
 * Los panes POR PIEZA que la caja puede mandar a producir: pastelitos y
 * bolitas, que se hornean al pedido y no salen de un molde. La casa pidió
 * (15/12) poder mandarlos desde aquí, hasta abajo, con la cantidad TECLEADA.
 * El nombre es el del producto en el catálogo, para que Producción y Empaque
 * lo empaten por sabor.
 */
const PIEZAS_A_PRODUCIR = [
  'Pastelitos de Jamón y Queso',
  'Pastelitos de Lomo',
  'Pastelitos solo queso',
  'Bolitas de Queso Philadelphia',
] as const

/** ¿Este encargo es de los que se entregan hoy (o ya se pasaron)? */
function esDeHoy(e: Encargo): boolean {
  if (!e.fecha_entrega) return true // "paso más tarde" es hoy
  const entrega = new Date(e.fecha_entrega + 'T12:00:00')
  const hoy = new Date()
  hoy.setHours(12, 0, 0, 0)
  return entrega.getTime() <= hoy.getTime()
}

function porHora(a: Encargo, b: Encargo): number {
  const ha = minutosDeHora(a.hora_entrega)
  const hb = minutosDeHora(b.hora_entrega)
  if (ha === hb) return a.created_at < b.created_at ? -1 : 1
  if (ha === null) return 1
  if (hb === null) return -1
  return ha - hb
}

/** Un bloque del cajón, con su título y su cuenta. */
function Bloque({
  titulo,
  cuenta,
  children,
  accion,
}: {
  titulo: string
  cuenta?: string
  children: React.ReactNode
  accion?: { texto: string; onClick: () => void }
}) {
  return (
    <section className="px-4 py-4 border-t border-sa-green-ink/10 first:border-t-0">
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <p className="font-display text-lg text-sa-green-ink">{titulo}</p>
        <div className="flex items-baseline gap-3 shrink-0">
          {cuenta && (
            <span className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/45">
              {cuenta}
            </span>
          )}
          {accion && (
            <button
              onClick={accion.onClick}
              className="font-mono text-[11px] uppercase tracking-wide text-sa-green hover:brightness-110"
            >
              {accion.texto}
            </button>
          )}
        </div>
      </div>
      {children}
    </section>
  )
}

/**
 * Lo que queda de un sabor, con su foto y contado en moldes.
 *
 * Los de 48 y los de 24 van en renglones distintos y **nunca sumados**: diez
 * moldes de 24 son diez de 24, no cinco de 48. El que esté en cero no se
 * pinta — un «0 de 24» en un día en que solo se usaron moldes de 48 no
 * significa nada y solo quita sitio.
 */
function Queda({ e, base }: { e: ExistenciaPorMolde; base: string }) {
  const foto = urlDeFoto(e.imagen_url, base)
  const bolsas = ([48, 24] as const)
    .map((m) => ({ molde: m, cuadros: Math.max(0, m === 48 ? e.libres_48 : e.libres_24) }))
    .filter((b) => b.cuadros > 0)
  const agotado = bolsas.length === 0

  return (
    <div className="flex items-center gap-3 py-1.5 border-b border-sa-green-ink/5 last:border-0">
      {foto && <img src={foto} alt="" className="w-9 h-9 object-contain shrink-0" />}
      <div className="min-w-0 flex-1">
        <p className="font-body text-sm text-sa-green-ink leading-tight truncate">{e.sabor}</p>
        <p className="font-mono text-[10px] uppercase tracking-wide text-sa-green-ink/45">
          {agotado
            ? 'no queda nada'
            : bolsas.map((b) => `${b.cuadros} de ${b.molde}`).join(' · ') + ' cuadros'}
        </p>
      </div>
      <p
        className={[
          'font-display text-right shrink-0 leading-tight',
          agotado ? 'text-sm text-sa-strawberry' : 'text-lg text-sa-green-ink',
        ].join(' ')}
      >
        {agotado
          ? 'se acabó'
          : bolsas.map((b) => enMoldes(b.cuadros, b.molde).texto).join(' · ')}
      </p>
    </div>
  )
}

export function PanelDeProduccion() {
  const navigate = useNavigate()
  // Las órdenes de producción: lo que se está haciendo. Desde el rediseño del
  // 15/12 ya no hay «horno» que sostenga tandas (el inventario sube al armar),
  // así que la caja muestra qué se está haciendo y para cuándo, no qué hay en
  // el horno.
  const [ordenes, setOrdenes] = useState<OrdenDeProduccion[]>([])
  const [sabores, setSabores] = useState<ExistenciaPorMolde[]>([])
  const [encargos, setEncargos] = useState<Encargo[]>([])
  const [abierto, setAbierto] = useState(false)
  const [ahora, setAhora] = useState(() => new Date())
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const empleado = usePosStore((s) => s.empleado)
  const esGerencia = ['administrador', 'gerente'].includes(empleado?.rol ?? '')
  const [pedido, setPedido] = useState<Record<string, number>>({})
  const [molde, setMolde] = useState<Molde>(48)
  // Lo que se pide POR PIEZA (pastelitos y bolitas): no sale de un molde, se
  // hornea al pedido, y la casa pidió teclear la cantidad (no picar «+»).
  const [pedidoPiezas, setPedidoPiezas] = useState<Record<string, number>>({})
  const [mandando, setMandando] = useState(false)

  const base = import.meta.env.BASE_URL

  /**
   * Lo que se lee SIEMPRE, con el cajón cerrado: es lo que alimenta el botón.
   *
   * Las dos consultas van en paralelo y cada una se traga su propio error: si
   * el horno no contesta, los encargos igual se ven. La caja tiene que poder
   * cobrar aunque esto falle — un error aquí no es su problema.
   */
  const cargarResumen = useCallback(async () => {
    const [o, e] = await Promise.all([
      listarOrdenesDeProduccion(sb, false).catch(() => [] as OrdenDeProduccion[]),
      listarEncargos(sb).catch(() => [] as Encargo[]),
    ])
    setOrdenes(o)
    setEncargos(e)
  }, [])

  /** Las existencias son más pesadas y solo se miran con el cajón abierto. */
  const cargarSabores = useCallback(async () => {
    setSabores(await listarExistenciasPorMolde(sb).catch(() => []))
  }, [])

  useEffect(() => {
    void cargarResumen()
    // En vivo cuando el horno saca algo o empaque marca una caja, y cada 10 s
    // por si el canal se cae: era el reclamo de la casa, que la caja tardaba
    // en enterarse de que ya había pan.
    const t = setInterval(() => void cargarResumen(), REFRESCO_MS)
    const off = suscribirProduccion(sb, () => {
      void cargarResumen()
      if (abiertoRef.current) void cargarSabores()
    })
    return () => {
      clearInterval(t)
      off()
    }
  }, [cargarResumen, cargarSabores])

  // El canal necesita saber si el cajón está abierto sin volver a suscribirse
  // cada vez que se abre o se cierra.
  const abiertoRef = useRef(abierto)
  useEffect(() => { abiertoRef.current = abierto }, [abierto])

  useEffect(() => {
    if (!abierto) return
    void cargarSabores()
    // Se releen mientras el cajón está abierto, no una sola vez al abrirlo.
    // Era el defecto que reportó la casa: con el cajón abierto en el
    // mostrador, el horno sacaba una charola y «Lo que queda» se quedaba
    // congelado en lo que hubiera cuando se abrió.
    const existencias = setInterval(() => void cargarSabores(), REFRESCO_MS)
    const t = setInterval(() => setAhora(new Date()), 1000)
    return () => {
      clearInterval(existencias)
      clearInterval(t)
    }
  }, [abierto, cargarSabores])

  // Un tic lento siempre encendido, para que el titular del botón («se pasó de
  // su hora») no se quede viejo con el cajón cerrado.
  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 30000)
    return () => clearInterval(t)
  }, [])

  const { deHoy, sinEmpacar, listos } = useMemo(() => {
    const hoy = encargos.filter(esDeHoy).sort(porHora)
    return {
      deHoy: hoy,
      sinEmpacar: hoy.filter((e) => !e.empacado_at),
      listos: hoy.filter((e) => e.empacado_at),
    }
  }, [encargos])

  // Lo que se está haciendo: renglones de hoy que Producción todavía no termina
  // (van menos de lo pedido). Reemplaza al viejo «qué hay en el horno»: con el
  // flujo nuevo el pan entra al inventario al armarse, no al salir del horno.
  const enProceso = useMemo(() => {
    const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
    const lista: { orden: OrdenDeProduccion; item: ItemDeProduccion }[] = []
    for (const o of ordenes) {
      if (o.estado === 'cancelada' || diasHasta(o.fecha, ahora) > 0) continue
      for (const item of o.items) {
        if ((item.unidad === 'molde' || item.unidad === 'pieza') && item.armados < item.moldes) {
          lista.push({ orden: o, item })
        }
      }
    }
    const rango = (x: { orden: OrdenDeProduccion }): [number, number] => {
      const min = minutosDeHora(x.orden.hora_objetivo)
      return [min !== null && ahoraMin > min ? 0 : 1, min ?? 9999]
    }
    return lista.sort((a, b) => {
      const ra = rango(a), rb = rango(b)
      return ra[0] - rb[0] || ra[1] - rb[1] || a.item.sabor.localeCompare(b.item.sabor, 'es')
    })
  }, [ordenes, ahora])

  // Cuántos renglones en proceso ya se pasaron de su hora: es lo más urgente.
  const tardeProd = useMemo(() => {
    const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
    return enProceso.filter(({ orden }) => {
      const min = minutosDeHora(orden.hora_objetivo)
      return min !== null && ahoraMin > min
    }).length
  }, [enProceso, ahora])

  const aMandar = useMemo(() => Object.values(pedido).reduce((s, n) => s + n, 0), [pedido])
  const aMandarPiezas = useMemo(
    () => Object.values(pedidoPiezas).reduce((s, n) => s + n, 0),
    [pedidoPiezas],
  )

  async function mandar() {
    const moldesItems = Object.entries(pedido)
      .filter(([, n]) => n > 0)
      .map(([sabor, moldes]) => ({ sabor, moldes, molde }))
    // Las piezas van con `unidad: 'pieza'` y sin molde: así Producción las pide
    // en piezas y no inventa cuadros que no existen.
    const piezasItems = Object.entries(pedidoPiezas)
      .filter(([, n]) => n > 0)
      .map(([sabor, moldes]) => ({ sabor, moldes, unidad: 'pieza' as const }))
    const items = [...moldesItems, ...piezasItems]
    if (items.length === 0) return
    setMandando(true)
    try {
      await mandarAProducir(sb, items)
      const partes: string[] = []
      if (aMandar > 0) partes.push(`${aMandar} molde${aMandar === 1 ? '' : 's'} de ${molde} (${aMandar * molde} cuadros)`)
      if (aMandarPiezas > 0) partes.push(`${aMandarPiezas} pieza${aMandarPiezas === 1 ? '' : 's'} (pastelitos/bolitas)`)
      setAviso(`Mandados a hacer ${partes.join(' y ')}. Ya salió en la pantalla de Producción.`)
      setPedido({})
      setPedidoPiezas({})
      setError(null)
      await cargarResumen()
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setMandando(false)
    }
  }

  const tarde = tardeProd

  /**
   * Lo que dice el botón.
   *
   * Una sola cosa, la más urgente, y en el orden en que duele: lo que se pasó
   * de su hora primero, después un encargo de hoy sin empacar, y si no, lo que
   * se está haciendo. Si el botón dijera las tres cifras siempre, nadie leería
   * ninguna.
   */
  const etiqueta = tarde > 0
    ? `${tarde} se pasó de su hora`
    : sinEmpacar.length > 0
      ? `${sinEmpacar.length} encargo${sinEmpacar.length === 1 ? '' : 's'} por empacar`
      : enProceso.length > 0
        ? `${enProceso.length} haciéndose`
        : null

  return (
    <div className="relative">
      <button
        onClick={() => setAbierto((v) => !v)}
        className={[
          'font-mono text-xs uppercase tracking-wide px-4 py-2 rounded-full border transition-colors',
          tarde > 0
            ? 'bg-sa-cream text-sa-green border-sa-cream animate-pulse'
            : 'bg-sa-cream-warm/10 hover:bg-sa-cream-warm/20 text-sa-cream border-sa-cream/20',
        ].join(' ')}
      >
        Producción{etiqueta ? ` · ${etiqueta}` : ''}
      </button>

      {abierto && (
        <>
          {/* Un velo para cerrar tocando fuera: en táctil no hay «clic
              afuera» que se sienta natural sin esto. */}
          <div className="fixed inset-0 z-40" onClick={() => setAbierto(false)} />
          {/* En PC cuelga del botón; en teléfono y tableta parada se pega a
              los bordes de la pantalla, porque 28 rem no caben al lado del
              botón y el cajón salía cortado por la izquierda. */}
          <div className="fixed inset-x-2 top-[4.5rem] lg:absolute lg:inset-x-auto lg:right-0 lg:top-full lg:mt-2 z-50 lg:w-[28rem] max-h-[85dvh] overflow-y-auto rounded-sa-lg bg-white shadow-sa-lg border border-sa-green-ink/10 text-left">
            {error && (
              <p className="font-body text-sm bg-sa-strawberry/15 border-l-4 border-sa-strawberry px-4 py-3">
                {error}
              </p>
            )}
            {aviso && (
              <div className="flex items-start gap-2 bg-sa-mint/15 border-l-4 border-sa-mint px-4 py-3">
                <p className="font-body text-sm flex-1">{aviso}</p>
                <button
                  onClick={() => setAviso(null)}
                  className="font-mono text-[10px] uppercase tracking-wide text-sa-green-ink/50"
                >
                  Cerrar
                </button>
              </div>
            )}

            {/* ── 1. LO QUE SE ESTÁ HACIENDO ── «¿qué viene y para cuándo?».
                 Reemplaza al viejo «En el horno»: con el flujo nuevo (15/12) el
                 pan entra al inventario al armarse, así que la caja ve qué está
                 haciendo Producción y para cuándo, no qué hay en el horno. */}
            <Bloque
              titulo="Lo que se está haciendo"
              cuenta={enProceso.length > 0 ? `${enProceso.length}` : undefined}
            >
              {enProceso.length === 0 ? (
                <p className="font-body text-sm text-sa-green-ink/50">Nada en producción ahorita.</p>
              ) : (
                enProceso.map(({ orden, item }) => {
                  const foto = urlDeFoto(item.imagen_url, base)
                  const min = minutosDeHora(orden.hora_objetivo)
                  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
                  const tardeItem = min !== null && ahoraMin > min
                  const tam = item.unidad === 'pieza' ? 'pieza' : `molde de ${item.molde}`
                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 py-1.5 border-b border-sa-green-ink/5 last:border-0"
                    >
                      {foto && <img src={foto} alt="" className="w-9 h-9 object-contain shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <p className="font-body text-sa-green-ink leading-tight truncate">
                          {item.sabor}
                          <span className="text-sa-green-ink/45"> · {tam}</span>
                        </p>
                        <p className="font-mono text-[10px] uppercase tracking-wide text-sa-green-ink/45">
                          van {item.armados} de {item.moldes}
                        </p>
                      </div>
                      {orden.hora_objetivo && (
                        <p
                          className={[
                            'font-mono text-sm shrink-0 text-right',
                            tardeItem ? 'text-sa-green font-semibold' : 'text-sa-green-ink/60',
                          ].join(' ')}
                        >
                          {tardeItem ? 'se pasó' : horaEn12h(orden.hora_objetivo)}
                        </p>
                      )}
                    </div>
                  )
                })
              )}
            </Bloque>

            {/* ── 3. ENCARGOS ── lo primero del negocio */}
            <Bloque
              titulo="Encargos de hoy"
              cuenta={deHoy.length > 0 ? `${listos.length} de ${deHoy.length} listos` : undefined}
              accion={{ texto: 'Abrir', onClick: () => { setAbierto(false); navigate('/encargos') } }}
            >
              {deHoy.length === 0 ? (
                <p className="font-body text-sm text-sa-green-ink/50">
                  Nadie pasa hoy por un encargo.
                </p>
              ) : (
                deHoy.map((e) => (
                  <div
                    key={e.id}
                    className="flex items-center gap-3 py-1.5 border-b border-sa-green-ink/5 last:border-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-body text-sm text-sa-green-ink leading-tight truncate">
                        {e.cliente}
                        <span className="font-mono text-[10px] text-sa-green-ink/40"> #{e.folio}</span>
                      </p>
                      <p className="font-mono text-[10px] uppercase tracking-wide text-sa-green-ink/45">
                        {horaEn12h(e.hora_entrega) || 'sin hora'} · {e.piezas} pieza{e.piezas === 1 ? '' : 's'} ·{' '}
                        {mxn(e.total)}
                      </p>
                    </div>
                    {/* Lo que Empaque le contesta a la caja: si la caja ya
                        está hecha o el cliente va a tener que esperar. */}
                    <span
                      className={[
                        'shrink-0 font-mono text-[10px] uppercase tracking-wide rounded-full px-2 py-0.5',
                        e.empacado_at
                          ? 'bg-sa-mint/25 text-sa-green-ink'
                          : 'bg-sa-banana/25 text-sa-green-ink',
                      ].join(' ')}
                    >
                      {e.empacado_at ? 'listo' : 'por empacar'}
                    </span>
                  </div>
                ))
              )}
            </Bloque>

            {/* ── 4. LO QUE QUEDA ── en moldes y cuartos */}
            <Bloque titulo="Lo que queda">
              {sabores.length === 0 ? (
                <p className="font-body text-sm text-sa-green-ink/50">
                  Todavía no se hornea nada hoy.
                </p>
              ) : (
                sabores.map((e) => <Queda key={e.sabor} e={e} base={base} />)
              )}
            </Bloque>

            {/* ── 5. MANDAR A HACER ── solo gerencia: un cajero no decide qué
                se hornea. Va al final porque es lo que menos veces se hace. */}
            {esGerencia && (
              <section className="px-4 py-4 border-t border-sa-green-ink/10 bg-sa-cream-soft/50">
                <p className="font-display text-lg text-sa-green-ink mb-1">Mandar a hacer</p>

                {sabores.length > 0 && (
                  <>
                <p className="font-body text-xs text-sa-green-ink/55 mb-3">
                  Se pide en moldes. El tamaño de los paquetes se decide
                  después, conforme se vendan.
                </p>

                {sabores.map((e) => {
                  const n = pedido[e.sabor] ?? 0
                  const foto = urlDeFoto(e.imagen_url, base)
                  return (
                    <div key={e.sabor} className="flex items-center gap-2 py-1.5">
                      {foto && <img src={foto} alt="" className="w-8 h-8 object-contain shrink-0" />}
                      <p className="font-body text-sm text-sa-green-ink flex-1 min-w-0 truncate">
                        {e.sabor}
                      </p>
                      <button
                        onClick={() => setPedido((p) => ({ ...p, [e.sabor]: Math.max(0, n - 1) }))}
                        disabled={n === 0}
                        className="w-9 h-9 rounded-full border border-sa-green-ink/15 text-sa-green-ink/60 disabled:opacity-25 shrink-0"
                        aria-label={`Quitar un molde de ${e.sabor}`}
                      >
                        −
                      </button>
                      <span className="font-mono text-sm w-10 text-center tabular-nums shrink-0">
                        {n > 0 ? n : '—'}
                      </span>
                      <button
                        onClick={() => setPedido((p) => ({ ...p, [e.sabor]: n + 1 }))}
                        className="w-9 h-9 rounded-full bg-sa-green text-sa-cream font-display shrink-0"
                        aria-label={`Agregar un molde de ${e.sabor}`}
                      >
                        +
                      </button>
                    </div>
                  )
                })}

                {/* El molde va junto al total, que es lo último que se mira
                    antes de mandar: primero se decide QUÉ y cuánto, y con eso
                    enfrente, en qué molde entra. */}
                <div className="flex items-center gap-2 mt-3 pt-3 border-t border-sa-green-ink/10">
                  <span className="font-mono text-[10px] uppercase tracking-wide text-sa-green-ink/55">
                    Molde
                  </span>
                  {MOLDES.map((m) => (
                    <button
                      key={m}
                      onClick={() => setMolde(m)}
                      aria-pressed={molde === m}
                      className={[
                        'font-display text-sm px-3 py-1.5 rounded-full border transition-colors',
                        molde === m
                          ? 'bg-sa-green text-sa-cream border-sa-green'
                          : 'border-sa-green-ink/15 text-sa-green-ink/60',
                      ].join(' ')}
                    >
                      {m}
                    </button>
                  ))}
                  <span className="font-mono text-[11px] text-sa-green-ink/50 ml-auto">
                    {aMandar > 0 ? `${aMandar} × ${molde} = ${aMandar * molde} cuadros` : ''}
                  </span>
                </div>
                  </>
                )}

                {/* Pastelitos y bolitas: se hornean al pedido, no salen de un
                    molde, y se piden por PIEZA con la cantidad tecleada. Van
                    hasta abajo, como pidió la casa. */}
                <div className={sabores.length > 0 ? 'mt-4 pt-3 border-t border-sa-green-ink/10' : ''}>
                  <p className="font-body text-xs text-sa-green-ink/55 mb-2">
                    Pastelitos y bolitas · se piden por pieza (teclea cuántas)
                  </p>
                  {PIEZAS_A_PRODUCIR.map((sabor) => {
                    const n = pedidoPiezas[sabor] ?? 0
                    return (
                      <div key={sabor} className="flex items-center gap-2 py-1.5">
                        <p className="font-body text-sm text-sa-green-ink flex-1 min-w-0 truncate">{sabor}</p>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          value={n > 0 ? n : ''}
                          onChange={(ev) => {
                            const v = Math.max(0, Math.floor(Number(ev.target.value) || 0))
                            setPedidoPiezas((p) => ({ ...p, [sabor]: v }))
                          }}
                          placeholder="0"
                          className="w-20 h-9 rounded-sa border border-sa-green-ink/20 text-center font-mono text-sm tabular-nums shrink-0"
                          aria-label={`Cuántas piezas de ${sabor}`}
                        />
                        <span className="font-mono text-[10px] uppercase tracking-wide text-sa-green-ink/45 w-9 shrink-0">pzas</span>
                      </div>
                    )
                  })}
                </div>

                <button
                  onClick={() => void mandar()}
                  disabled={mandando || (aMandar === 0 && aMandarPiezas === 0)}
                  className="w-full mt-3 h-12 rounded-sa-lg bg-sa-green text-sa-cream font-display text-lg disabled:opacity-40 active:scale-95 transition-all"
                >
                  {mandando ? 'Mandando…' : 'Mandar a producción'}
                </button>
              </section>
            )}
          </div>
        </>
      )}
    </div>
  )
}
