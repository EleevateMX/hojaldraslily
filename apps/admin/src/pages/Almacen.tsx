import { useCallback, useEffect, useMemo, useState } from 'react'
import { sb } from '../lib/sb'
import {
  listarEncargos,
  encargosPorDia,
  diasHasta,
  tituloDelDia,
  cobrarEncargo,
  cancelarEncargo,
  crearEncargo,
  listarProductosDelDia,
  partirNombreDeVenta,
  horaEn12h,
  fichasDeEncargos,
  type Encargo,
  type ProductoDelDia,
} from '@lily/supabase'
import { SelectorDeHora, SelectorDeFecha } from '@lily/ui'
import { mxn, mensajeDeError, urlDeFoto, medidaDeVenta } from '@lily/utils'
import { PageHeader, Loading, ErrorMsg, cx } from '../ui'

/**
 * Una ficha: el encargo en una línea, para el tablero del día.
 *
 * Nombre, hora exacta y piezas; si ya está empacado lo dice, y si se pasó de
 * su día va en carmín profundo (el rosa de la marca se ve despintado, §4).
 */
function Ficha({ e }: { e: Encargo }) {
  const vencido = e.fecha_entrega != null && diasHasta(e.fecha_entrega) < 0
  return (
    <div
      className={[
        'rounded-sa px-3 py-2 border bg-white min-w-[160px]',
        vencido ? 'border-sa-green-deep/50' : e.empacado_at ? 'border-sa-mint/60' : 'border-sa-green-ink/10',
      ].join(' ')}
    >
      <p className="font-display text-base text-sa-green-ink leading-tight truncate">{e.cliente}</p>
      <p className="font-mono text-[11px] text-sa-green-ink/60 mt-0.5">
        {horaEn12h(e.hora_entrega) || 'sin hora'} · {e.piezas} pz · #{e.folio}
      </p>
      {(vencido || e.empacado_at || e.para_viaje || e.estado === 'pagado') && (
        <p
          className={[
            'font-mono text-[10px] uppercase tracking-wide mt-1',
            vencido ? 'text-sa-green-deep font-semibold' : e.empacado_at ? 'text-sa-mint' : 'text-sa-green-ink/60',
          ].join(' ')}
        >
          {[
            vencido ? 'se pasó' : null,
            e.empacado_at ? 'empacado' : null,
            e.estado === 'pagado' ? 'pagado' : null,
            e.para_viaje ? 'de viaje' : null,
          ].filter(Boolean).join(' · ')}
        </p>
      )}
    </div>
  )
}

/**
 * El tablero del día: los encargos de hoy como fichas, por hora, y aparte
 * los de mañana temprano (antes de las 10:30), que se preparan hoy.
 *
 * Lo pidió gerencia así: «si tienes uno a las 12 y otro a la 1:02, que
 * aparezcan ahí como fichas de ese día». Es la vista de control de un
 * vistazo; las tarjetas con el detalle siguen abajo.
 */
export function TableroDelDia({ encargos }: { encargos: Encargo[] }) {
  const { hoy, mananaTemprano } = fichasDeEncargos(encargos)
  if (hoy.length === 0 && mananaTemprano.length === 0) return null
  const nHoy = hoy.reduce((s, h) => s + h.encargos.length, 0)
  return (
    <div className="rounded-sa bg-sa-cream-warm/50 border-l-4 border-sa-banana px-5 py-4 space-y-4">
      {nHoy > 0 && (
        <div>
          <p className="font-display text-lg text-sa-green-ink">
            {nHoy === 1 ? 'Un encargo se entrega hoy' : `${nHoy} encargos se entregan hoy`}
          </p>
          <div className="mt-3 space-y-3">
            {hoy.map((h) => (
              <div key={h.minutos ?? 'sin-hora'} className="flex flex-wrap items-start gap-2">
                <p className="font-display text-base text-sa-green-deep w-28 shrink-0 pt-2">{h.titulo}</p>
                <div className="flex flex-wrap gap-2 flex-1">
                  {h.encargos.map((e) => <Ficha key={e.id} e={e} />)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {mananaTemprano.length > 0 && (
        <div className={nHoy > 0 ? 'pt-3 border-t border-sa-banana/40' : ''}>
          <p className="font-display text-lg text-sa-green-ink">
            Mañana temprano · antes de las 10:30 a.m.
            <span className="font-body text-sm text-sa-green-ink/60"> — se preparan hoy</span>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {mananaTemprano.map((e) => <Ficha key={e.id} e={e} />)}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Almacén: lo que está apartado y para quién.
 *
 * La regla del negocio, y es la que manda en toda esta pantalla: **apartar no
 * es vender**. Cuando alguien encarga 20 piezas, esas 20 se separan aquí —
 * dejan de estar libres para el mostrador — pero **siguen en el inventario
 * hasta que se pagan**. Si el cliente no llega, la mercancía nunca se fue.
 *
 * Por eso hay tres números distintos y no uno:
 *   · lo que hay          (disponible)
 *   · lo apartado         (comprometido, sin pagar)
 *   · lo libre            (lo que sí se puede vender hoy)
 *
 * Cobrar es lo único que descuenta. Y cobra por el mismo camino que una venta
 * de mostrador, así que cae en el corte de caja y saca su comanda.
 */

/**
 * Cuántos días faltan para una fecha de entrega.
 *
 * Las DOS fechas se comparan al mediodía. Comparar la entrega (mediodía)
 * contra el arranque del día (medianoche) daba medio día de diferencia, y
 * `Math.round` lo subía a 1: un encargo de HOY salía rotulado «Mañana», que
 * es exactamente el error que hace que nadie lo prepare a tiempo.
 */
function TarjetaEncargo({
  e,
  base,
  ocupado,
  onCobrar,
  onCancelar,
}: {
  e: Encargo
  base: string
  ocupado: boolean
  onCobrar: () => void
  onCancelar: () => void
}) {
  // Un encargo cuya fecha ya pasó no se esconde: se marca. Es justo el que
  // hay que llamar por teléfono.
  const vencido = e.fecha_entrega != null && diasHasta(e.fecha_entrega) < 0

  return (
    <div
      className={[
        'rounded-sa border p-5',
        vencido ? 'bg-sa-green-deep/8 border-sa-green-deep/40' : 'bg-white border-sa-green-ink/10',
      ].join(' ')}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-xl text-sa-green-ink leading-tight">{e.cliente}</p>
          <p className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/50 mt-1">
            {/* El folio se asigna al cobrar: un encargo sin pagar dice
                «pendiente» en vez de un «#» vacío. */}
            {e.folio != null ? `Encargo #${e.folio}` : 'Encargo · folio pendiente'}
            {e.telefono ? ` · ${e.telefono}` : ''}
          </p>
          {/* Lo que Empaque le contesta a gerencia. */}
          {e.empacado_at && (
            <p className="font-mono text-[10px] uppercase tracking-wide text-sa-green-ink bg-sa-mint/25 rounded-full px-2 py-0.5 inline-block mt-1">
              Empacado{e.empacado_por ? ` · ${e.empacado_por}` : ''}
            </p>
          )}
        </div>
        <div className="text-right shrink-0">
          <p
            className={[
              'font-display text-lg leading-none',
              vencido ? 'text-sa-green-deep' : 'text-sa-green-ink',
            ].join(' ')}
          >
            {tituloDelDia(e.fecha_entrega)}
          </p>
          {e.hora_entrega && (
            <p className="font-mono text-[11px] text-sa-green-ink/50 mt-1">{horaEn12h(e.hora_entrega)}</p>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {e.items.map((i) => {
          const { sabor, medida } = partirNombreDeVenta(i.producto)
          const foto = urlDeFoto(i.imagen_url, base)
          return (
            <div key={i.id} className="flex items-center gap-3">
              {foto && <img src={foto} alt="" className="w-9 h-9 object-contain shrink-0" />}
              <span className="font-display text-lg text-sa-green-ink w-10 shrink-0 tabular-nums">
                {i.cantidad}
              </span>
              <span className="font-body text-sm text-sa-green-ink flex-1 min-w-0">
                {sabor}
                {medida && (
                  <span className="text-sa-green-ink/50"> · {medida}</span>
                )}
              </span>
              <span className="font-mono text-sm text-sa-green-ink/60 shrink-0">
                {mxn(i.cantidad * i.precio_unitario)}
              </span>
            </div>
          )
        })}
      </div>

      {e.nota && (
        <p className="font-body text-sm text-sa-green-ink/65 mt-3 bg-sa-cream-soft rounded-sa px-3 py-2">
          {e.nota}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-4 border-t border-sa-green-ink/8">
        <div>
          <p className="font-display text-2xl text-sa-green leading-none">{mxn(e.total)}</p>
          {e.anticipo > 0 && (
            <p className="font-body text-xs text-sa-green-ink/60 mt-1">
              Dejó {mxn(e.anticipo)} de anticipo · faltan {mxn(e.total - e.anticipo)}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={onCancelar} disabled={ocupado} className={cx.btnSec}>
            Cancelar
          </button>
          <button onClick={onCobrar} disabled={ocupado} className={cx.btnPrimary}>
            {ocupado ? 'Cobrando…' : 'Cobrar y entregar'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** El formulario de apartar. Corto a propósito: nombre, piezas y cuándo. */
function Apartar({
  existencias,
  base,
  onListo,
}: {
  existencias: ProductoDelDia[]
  base: string
  onListo: (mensaje: string) => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [cliente, setCliente] = useState('')
  const [telefono, setTelefono] = useState('')
  const [fecha, setFecha] = useState('')
  const [hora, setHora] = useState('')
  const [nota, setNota] = useState('')
  const [piezas, setPiezas] = useState<Record<string, number>>({})
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const total = useMemo(
    () =>
      existencias.reduce((s, f) => s + (piezas[f.producto_id] ?? 0) * Number(f.precio), 0),
    [existencias, piezas],
  )
  const cuantas = Object.values(piezas).reduce((s, n) => s + n, 0)

  async function guardar() {
    const items = Object.entries(piezas)
      .filter(([, n]) => n > 0)
      .map(([producto_id, cantidad]) => ({ producto_id, cantidad }))
    if (items.length === 0 || cliente.trim().length < 2) return
    setGuardando(true)
    setError(null)
    try {
      await crearEncargo(sb, {
        cliente: cliente.trim(),
        items,
        telefono: telefono.trim() || undefined,
        fecha_entrega: fecha || undefined,
        hora_entrega: hora.trim() || undefined,
        nota: nota.trim() || undefined,
      })
      onListo(`Apartado para ${cliente.trim()}: ${cuantas} pieza${cuantas === 1 ? '' : 's'}.`)
      setCliente(''); setTelefono(''); setFecha(''); setHora(''); setNota(''); setPiezas({})
      setAbierto(false)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className={cx.panel}>
      <button
        onClick={() => setAbierto((v) => !v)}
        className="w-full flex items-center justify-between gap-4 text-left"
      >
        <div>
          <p className="font-display text-xl text-sa-green-ink">Apartar un encargo</p>
          <p className="font-body text-sm text-sa-green-ink/60 mt-0.5">
            Se separa en almacén. No se descuenta del inventario hasta que se
            cobre.
          </p>
        </div>
        <span className="font-mono text-xs uppercase tracking-wide text-sa-green shrink-0">
          {abierto ? 'Cerrar' : 'Abrir'}
        </span>
      </button>

      {abierto && (
        <div className="mt-5 space-y-4">
          {error && <ErrorMsg>{error}</ErrorMsg>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={cx.label}>¿Quién encarga?</label>
              <input
                className={cx.input}
                value={cliente}
                onChange={(ev) => setCliente(ev.target.value)}
                placeholder="Nombre"
              />
            </div>
            <div>
              <label className={cx.label}>Teléfono (opcional)</label>
              <input
                className={cx.input}
                value={telefono}
                onChange={(ev) => setTelefono(ev.target.value)}
                inputMode="tel"
                placeholder="999…"
              />
            </div>
            <div>
              <label className={cx.label}>¿Para cuándo?</label>
              <SelectorDeFecha
                className={`${cx.input} text-left`}
                aria-label="Fecha de entrega"
                value={fecha}
                onChange={setFecha}
              />
            </div>
            <div>
              <label className={cx.label}>¿A qué hora? (opcional)</label>
              {/* Desplegable en 12 h, mañana y tarde: guarda «HH:MM», que
                  es lo que la cola sabe ordenar. */}
              <SelectorDeHora className={cx.input} value={hora} onChange={setHora} />
            </div>
          </div>

          <div>
            <label className={cx.label}>¿Qué lleva?</label>
            <div className="mt-2 space-y-1 max-h-80 overflow-y-auto pr-1">
              {existencias.map((f) => {
                const { sabor, medida } = partirNombreDeVenta(f.nombre)
                const n = piezas[f.producto_id] ?? 0
                const foto = urlDeFoto(f.imagen_url, base)
                // Se avisa, no se prohibe: se puede apartar mas de lo que hay
                // hoy porque para eso esta la orden de produccion.
                //
                // `paquetes_posibles` en null es "se hornea al pedido" (las
                // roscas, las trenzas, los panes), no "quedan cero": de esos
                // nunca hay que avisar nada.
                const pasado = f.paquetes_posibles !== null && n > f.paquetes_posibles
                return (
                  <div
                    key={f.producto_id}
                    className="flex items-center gap-3 py-2 border-b border-sa-green-ink/5 last:border-0"
                  >
                    {foto && <img src={foto} alt="" className="w-9 h-9 object-contain shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <p className="font-body text-sm text-sa-green-ink leading-tight">{sabor}</p>
                      <p className="font-mono text-[10px] uppercase tracking-wide text-sa-green-ink/45">
                        {[
                          medida || medidaDeVenta(f).texto,
                          f.paquetes_posibles === null
                            ? 'se hornea al pedido'
                            : `${f.paquetes_posibles} libre${f.paquetes_posibles === 1 ? '' : 's'}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {pasado && f.paquetes_posibles !== null && (
                        <p className="font-body text-[11px] text-sa-banana mt-0.5">
                          Hay que hornear {n - f.paquetes_posibles} más
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() =>
                          setPiezas((p) => ({ ...p, [f.producto_id]: Math.max(0, n - 1) }))
                        }
                        disabled={n === 0}
                        className="w-9 h-9 rounded-full border border-sa-green-ink/15 text-sa-green-ink/60 disabled:opacity-25"
                        aria-label={`Quitar uno de ${sabor}`}
                      >
                        −
                      </button>
                      {/*
                        Se teclea, igual que en la caja: hay encargos de 13 o
                        de 17 piezas, y subirlos de uno en uno es una pantalla
                        tactil pulsada trece veces. El tope de 999 evita que un
                        dedo pegado aparte un encargo absurdo.
                      */}
                      <input
                        type="text"
                        inputMode="numeric"
                        value={n === 0 ? '' : String(n)}
                        onChange={(e) =>
                          setPiezas((p) => ({
                            ...p,
                            [f.producto_id]: Math.min(999, Number(e.target.value.replace(/\D/g, '') || 0)),
                          }))
                        }
                        placeholder="0"
                        aria-label={`Cuántas de ${sabor}`}
                        className="font-mono text-base w-10 text-center tabular-nums bg-transparent border-b border-sa-green-ink/15 focus:outline-none focus:border-sa-green"
                      />
                      <button
                        onClick={() => setPiezas((p) => ({ ...p, [f.producto_id]: n + 1 }))}
                        className="w-9 h-9 rounded-full bg-sa-green text-sa-cream font-display"
                        aria-label={`Agregar uno de ${sabor}`}
                      >
                        +
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div>
            <label className={cx.label}>Nota (opcional)</label>
            <input
              className={cx.input}
              value={nota}
              onChange={(ev) => setNota(ev.target.value)}
              placeholder="Para un bautizo, sin azúcar glass…"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="font-body text-sm text-sa-green-ink/70">
              {cuantas > 0
                ? `${cuantas} pieza${cuantas === 1 ? '' : 's'} · ${mxn(total)}`
                : 'Todavía no ha puesto nada'}
            </p>
            <button
              onClick={() => void guardar()}
              disabled={cuantas === 0 || cliente.trim().length < 2 || guardando}
              className={cx.btnPrimary}
            >
              {guardando ? 'Apartando…' : 'Apartar'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function Almacen() {
  const [encargos, setEncargos] = useState<Encargo[]>([])
  const [existencias, setExistencias] = useState<ProductoDelDia[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)

  const base = import.meta.env.BASE_URL

  const cargar = useCallback(async (conSpinner = true) => {
    if (conSpinner) setCargando(true)
    try {
      const [e, x] = await Promise.all([listarEncargos(sb), listarProductosDelDia(sb)])
      setEncargos(e)
      setExistencias(x)
      setError(null)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  async function cobrar(e: Encargo) {
    setOcupado(e.id)
    try {
      const total = await cobrarEncargo(sb, e.id, 'efectivo')
      setAviso(
        `Cobrado ${mxn(total)} de ${e.cliente}. Ya salió del inventario y entró al corte de caja.`,
      )
      await cargar(false)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(null)
    }
  }

  async function cancelar(e: Encargo) {
    // Cancelar devuelve piezas al mostrador: se pregunta, porque deshacerlo
    // implica volver a capturar el encargo entero.
    if (!window.confirm(`¿Cancelar el encargo de ${e.cliente}? Las ${e.piezas} piezas vuelven a quedar libres.`)) return
    setOcupado(e.id)
    try {
      await cancelarEncargo(sb, e.id)
      setAviso(`Encargo de ${e.cliente} cancelado. Sus piezas volvieron a quedar libres.`)
      await cargar(false)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(null)
    }
  }

  if (cargando) return <Loading>Cargando el almacén…</Loading>

  const piezasApartadas = encargos.reduce((s, e) => s + e.piezas, 0)
  const dineroApartado = encargos.reduce((s, e) => s + e.total, 0)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Almacén"
        subtitle="Lo que está apartado y para quién. Apartar separa la mercancía, pero no la descuenta: eso pasa al cobrar."
      />

      {error && <ErrorMsg>{error}</ErrorMsg>}
      {aviso && (
        <div className="rounded-sa bg-sa-mint/10 border-l-4 border-sa-mint px-5 py-4 flex items-start gap-3">
          <p className="font-body text-sm text-sa-green-ink flex-1">{aviso}</p>
          <button
            onClick={() => setAviso(null)}
            className="font-mono text-xs uppercase tracking-wide text-sa-green-ink/50"
          >
            Cerrar
          </button>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <div className={cx.panelChico}>
          <p className={cx.label}>Encargos apartados</p>
          <p className="font-display text-2xl sm:text-3xl text-sa-green-ink mt-1">{encargos.length}</p>
        </div>
        <div className={cx.panelChico}>
          <p className={cx.label}>Piezas separadas</p>
          <p className="font-display text-2xl sm:text-3xl text-sa-green-ink mt-1">{piezasApartadas}</p>
        </div>
        <div className={cx.panelChico}>
          <p className={cx.label}>Dinero comprometido</p>
          <p className="font-display text-2xl sm:text-3xl text-sa-green mt-1">{mxn(dineroApartado)}</p>
        </div>
      </div>

      {/* Lo de hoy (y lo atrasado) primero, como fichas por hora, y lo de
          mañana temprano aparte: es lo unico accionable ahora. */}
      <TableroDelDia encargos={encargos} />

      <Apartar
        existencias={existencias}
        base={base}
        onListo={(m) => {
          setAviso(m)
          void cargar(false)
        }}
      />

      {encargos.length === 0 ? (
        <div className={cx.panel}>
          <p className="font-display text-xl text-sa-green-ink">No hay nada apartado</p>
          <p className={`font-body text-sm mt-1 ${cx.muted}`}>
            Cuando alguien encargue piezas, aparecen aquí separadas del
            mostrador hasta que las pague.
          </p>
        </div>
      ) : (
        /* Partidos por día de entrega, igual que en la caja: una lista
           corrida de treinta tarjetas no deja ver cuáles son de hoy. */
        <div className="space-y-5">
          {encargosPorDia(encargos).map((d) => (
            <div key={d.fecha ?? 'sin-fecha'} className="space-y-3">
              <div className="flex items-baseline gap-3">
                <p
                  className={[
                    'font-display text-xl leading-none',
                    d.vencido
                      ? 'text-sa-green-deep bg-sa-green-deep/25 rounded-full px-3 py-1'
                      : 'text-sa-green-ink',
                  ].join(' ')}
                >
                  {d.titulo}
                </p>
                <span className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/45">
                  {d.encargos.length} encargo{d.encargos.length === 1 ? '' : 's'}
                </span>
                <span className="flex-1 border-b border-sa-green-ink/10" />
              </div>
              {/* Y dentro del día, por hora, igual que en la caja. Con un
                  solo bloque el separador estorba más de lo que ayuda. */}
              {d.horas.map((h) => (
                <div key={h.minutos ?? 'sin-hora'} className="space-y-3">
                  {d.horas.length > 1 && (
                    <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-sa-green">
                      {h.titulo}
                    </p>
                  )}
                  {h.encargos.map((e) => (
                    <TarjetaEncargo
                      key={e.id}
                      e={e}
                      base={base}
                      ocupado={ocupado === e.id}
                      onCobrar={() => void cobrar(e)}
                      onCancelar={() => void cancelar(e)}
                    />
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
