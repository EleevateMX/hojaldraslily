import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePosStore } from '@/store/posStore'
import { sb } from '../lib/sb'
import { ventasDelTurno, ventasHistorial, cancelarVentaDelTurno, type VentaDelTurno } from '@lily/supabase'
import { mxn, mensajeDeError, horaEnMerida, fechaHoraEnMerida } from '@lily/utils'
import { ModalAutorizacion } from '@/components/pos/ModalAutorizacion'
import { imprimirComprobanteCancelacion, reimprimirTicketVenta } from '../lib/ticket'

/**
 * El «Historial de tickets» de la caja.
 *
 * Dos vistas:
 *  - **Este turno**: lo vendido del corte abierto, donde se puede DEVOLVER
 *    (cancelar) o MODIFICAR una venta con PIN de gerencia —solo del turno
 *    actual, porque tocar un corte cerrado cambia un turno ya firmado, y el
 *    servidor lo rechaza—.
 *  - **Todo el historial**: TODAS las ventas por fecha, de solo lectura. La
 *    casa lo pidió: «Todavía no hay ventas en este turno» era un callejón sin
 *    salida —no se podían ver las ventas de ayer—. Aquí se miran y se
 *    reimprimen, aunque el turno de hoy esté vacío o cerrado.
 */

/** La fecha de Mérida (UTC−6, sin horario de verano) con un corrimiento de días. */
function fechaMerida(offsetDias = 0): string {
  const d = new Date(Date.now() + offsetDias * 86_400_000)
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Merida' })
}

type Rango = { desde: string | null; hasta: string | null; label: string }
const RANGOS: Rango[] = [
  { label: 'Hoy', desde: fechaMerida(0), hasta: fechaMerida(0) },
  { label: 'Ayer', desde: fechaMerida(-1), hasta: fechaMerida(-1) },
  { label: '7 días', desde: fechaMerida(-6), hasta: fechaMerida(0) },
  { label: '30 días', desde: fechaMerida(-29), hasta: fechaMerida(0) },
  { label: 'Todo', desde: null, hasta: null },
]

export function Historial() {
  const navigate = useNavigate()
  const { corte, setModificacion, limpiarOrden } = usePosStore()

  // Si hay turno abierto se arranca en «Este turno»; si no, directo a «Todo»,
  // para que la pantalla nunca sea un callejón sin salida.
  const [vista, setVista] = useState<'turno' | 'todo'>(corte ? 'turno' : 'todo')
  const [rango, setRango] = useState<Rango>(RANGOS[2]) // 7 días por omisión

  const [ventas, setVentas] = useState<VentaDelTurno[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cancelando, setCancelando] = useState<VentaDelTurno | null>(null)
  const [modificando, setModificando] = useState<VentaDelTurno | null>(null)
  const [motivo, setMotivo] = useState('')
  const [pidiendoPin, setPidiendoPin] = useState(false)
  const [guardando, setGuardando] = useState(false)

  const cargar = useCallback(() => {
    setCargando(true)
    setError(null)
    const p =
      vista === 'turno'
        ? corte
          ? ventasDelTurno(sb, corte.id)
          : Promise.resolve([])
        : ventasHistorial(sb, rango.desde, rango.hasta, 1000)
    p.then(setVentas)
      .catch((e) => setError(mensajeDeError(e)))
      .finally(() => setCargando(false))
  }, [vista, corte, rango])

  useEffect(() => {
    cargar()
  }, [cargar])

  async function alAutorizar(nombre: string, jefeId: string) {
    setPidiendoPin(false)
    if (modificando) {
      const venta = modificando
      setModificando(null)
      limpiarOrden()
      setModificacion({
        ordenVieja: venta.id,
        folioVieja: venta.folio,
        credito: venta.total,
        autorizadoPor: jefeId,
      })
      navigate('/')
      return
    }
    const venta = cancelando
    if (!venta) return
    setGuardando(true)
    setError(null)
    try {
      await cancelarVentaDelTurno(sb, venta.id, motivo, jefeId)
      imprimirComprobanteCancelacion(venta.folio, venta.total, motivo, nombre)
      setCancelando(null)
      setMotivo('')
      cargar()
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setGuardando(false)
    }
  }

  // Solo se puede cancelar/modificar en «Este turno» con el corte abierto.
  const editable = vista === 'turno' && !!corte

  const chip = (activo: boolean) =>
    `font-mono text-xs uppercase tracking-wide px-4 py-2 rounded-full transition-colors ${
      activo ? 'bg-sa-green text-sa-cream' : 'bg-sa-cream-soft text-sa-green-ink/70 hover:bg-sa-cream-warm'
    }`

  return (
    <div className="h-dvh flex flex-col bg-sa-cream-paper overflow-hidden">
      <header className="bg-sa-green-deep text-sa-cream flex-shrink-0 flex items-center gap-4 px-4 md:px-6 py-3">
        <button onClick={() => navigate('/')} className="text-sa-cream/70 hover:text-sa-cream text-2xl">←</button>
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-sa-cream/50">Historial de tickets</p>
          <p className="font-display text-xl">
            {vista === 'turno' ? 'Ventas del turno' : 'Todas las ventas'}
          </p>
        </div>
      </header>

      {/* Toggle de vista + (en «Todo») los rangos de fecha. */}
      <div className="flex-shrink-0 border-b border-sa-green-ink/10 bg-white/50 px-4 md:px-6 py-3 space-y-3">
        <div className="flex gap-2">
          <button onClick={() => setVista('turno')} className={chip(vista === 'turno')}>
            Este turno
          </button>
          <button onClick={() => setVista('todo')} className={chip(vista === 'todo')}>
            Todo el historial
          </button>
        </div>
        {vista === 'todo' && (
          <div className="flex gap-2 flex-wrap">
            {RANGOS.map((r) => (
              <button
                key={r.label}
                onClick={() => setRango(r)}
                className={`font-mono text-[11px] uppercase tracking-wide px-3 py-1.5 rounded-full border transition-colors ${
                  rango.label === r.label
                    ? 'bg-sa-green-ink text-sa-cream border-sa-green-ink'
                    : 'bg-white border-sa-green-ink/15 text-sa-green-ink/60 hover:bg-sa-cream-warm'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 md:p-6">
        {error && (
          <div className="bg-sa-strawberry/10 border border-sa-strawberry/30 rounded-sa px-4 py-3 mb-4 max-w-2xl mx-auto">
            <p className="font-mono text-sm text-sa-strawberry">{error}</p>
          </div>
        )}
        {vista === 'turno' && !corte ? (
          <div className="max-w-2xl mx-auto text-center mt-8 space-y-3">
            <p className="font-mono text-sa-green-ink/50">No hay un turno abierto.</p>
            <button onClick={() => setVista('todo')} className={chip(false)}>
              Ver todo el historial
            </button>
          </div>
        ) : cargando ? (
          <p className="font-mono text-sa-green-ink/50 text-center mt-8">Cargando…</p>
        ) : ventas.length === 0 ? (
          <p className="font-mono text-sa-green-ink/50 text-center mt-8">
            {vista === 'turno'
              ? 'Todavía no hay ventas en este turno.'
              : 'No hay ventas en este rango de fechas.'}
          </p>
        ) : (
          <div className="max-w-2xl mx-auto space-y-3">
            {ventas.map((v) => {
              const cancelada = v.estado === 'cancelada'
              const modificada = !cancelada && v.modificada_en != null
              const inactiva = cancelada || modificada
              return (
                <div
                  key={v.id}
                  className={`bg-white rounded-sa p-4 shadow-sa-sm ${inactiva ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-display text-lg text-sa-green-ink">#{v.folio}</span>
                        {/* En «Todo» va la fecha completa (son de varios días);
                            en el turno basta la hora. */}
                        <span className="font-mono text-xs text-sa-green-ink/50">
                          {vista === 'todo' ? fechaHoraEnMerida(v.created_at) : horaEnMerida(v.created_at)}
                        </span>
                        <span className="font-mono text-[10px] uppercase tracking-wide bg-sa-cream-soft text-sa-green-ink/60 px-2 py-0.5 rounded-full">
                          {v.canal === 'rappi' ? 'Rappi' : (v.metodo_pago ?? '—')}
                        </span>
                        {cancelada && (
                          <span className="font-mono text-[10px] uppercase tracking-wide bg-sa-green-deep text-sa-cream px-2 py-0.5 rounded-full">
                            Cancelada
                          </span>
                        )}
                        {modificada && (
                          <span className="font-mono text-[10px] uppercase tracking-wide bg-sa-banana/80 text-sa-green-ink px-2 py-0.5 rounded-full">
                            Modificada
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 font-mono text-sm text-sa-green-ink/70 space-y-0.5">
                        {v.items.map((it, i) => (
                          <div key={i} className="truncate">×{it.cantidad} {it.nombre}</div>
                        ))}
                      </div>
                      {cancelada && v.cancelada_motivo && (
                        <p className="mt-1 font-mono text-xs text-sa-green-deep">Motivo: {v.cancelada_motivo}</p>
                      )}
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className={`font-display text-xl text-sa-green-ink ${inactiva ? 'line-through' : ''}`}>
                        {mxn(v.total)}
                      </div>
                      <div className="mt-2 flex flex-col gap-1.5 items-end">
                        {editable && !inactiva && (
                          <>
                            <button
                              onClick={() => { setModificando(v); setCancelando(null); setPidiendoPin(true) }}
                              className="font-mono text-xs uppercase tracking-wide bg-sa-green/10 hover:bg-sa-green/20 text-sa-green-deep px-3 py-1.5 rounded-full border border-sa-green/30"
                            >
                              Modificar
                            </button>
                            <button
                              onClick={() => { setCancelando(v); setModificando(null); setMotivo('') }}
                              className="font-mono text-xs uppercase tracking-wide bg-sa-strawberry/15 hover:bg-sa-strawberry/30 text-sa-strawberry px-3 py-1.5 rounded-full border border-sa-strawberry/30"
                            >
                              Cancelar / Devolver
                            </button>
                          </>
                        )}
                        {/* Reimprimir es de solo lectura: vale para toda venta,
                            de cualquier día, porque el papel es un hecho pasado. */}
                        <button
                          onClick={() => reimprimirTicketVenta(v)}
                          className="font-mono text-xs uppercase tracking-wide bg-sa-green-ink/5 hover:bg-sa-green-ink/10 text-sa-green-ink/70 px-3 py-1.5 rounded-full border border-sa-green-ink/15"
                        >
                          Reimprimir
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Paso 1: el motivo. Paso 2: el PIN de gerencia. */}
      {cancelando && !pidiendoPin && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="absolute inset-0 bg-sa-green-deep/60" onClick={() => setCancelando(null)} />
          <div className="relative bg-sa-cream-soft rounded-sa-lg shadow-sa w-full max-w-sm p-6">
            <h3 className="font-display text-2xl text-sa-green-ink leading-tight">Cancelar venta #{cancelando.folio}</h3>
            <p className="font-body text-sm text-sa-green-ink/60 mt-1 mb-4">
              Se devuelven {mxn(cancelando.total)} al cliente y la venta deja de contar en el corte.
              El dinero se entrega en el mostrador.
            </p>
            <label className="block font-mono text-xs uppercase tracking-wide text-sa-green-ink/60 mb-2">
              Motivo (p. ej. «hojaldra cruda», «cambio de pedido»)
            </label>
            <input
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Opcional"
              className="w-full px-4 py-3 bg-white border border-sa-green-ink/10 rounded-sa font-mono text-sm text-sa-green-ink focus:outline-none focus:ring-2 focus:ring-sa-green/30 mb-4"
            />
            <div className="flex gap-2">
              <button
                onClick={() => setCancelando(null)}
                className="flex-1 py-3 rounded-sa border border-sa-green-ink/15 text-sa-green-ink font-display"
              >
                No
              </button>
              <button
                onClick={() => setPidiendoPin(true)}
                disabled={guardando}
                className="flex-1 py-3 rounded-sa bg-sa-green-deep text-sa-cream font-display disabled:opacity-50"
              >
                Continuar
              </button>
            </div>
          </div>
        </div>
      )}

      <ModalAutorizacion
        open={pidiendoPin}
        accion={modificando ? `modificar la venta #${modificando.folio}` : `cancelar la venta #${cancelando?.folio ?? ''}`}
        onClose={() => setPidiendoPin(false)}
        onAutorizado={alAutorizar}
      />
    </div>
  )
}
