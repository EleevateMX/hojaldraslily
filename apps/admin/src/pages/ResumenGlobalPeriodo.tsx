import { useCallback, useEffect, useMemo, useState } from 'react'
import { sb } from '../lib/sb'
import {
  resumenGlobalPeriodo, conciliacionPeriodo, resumenPorBanco, marcarFolioFei, desmarcarFolioFei,
  type ResumenGlobal, type FolioConciliacion, type ResumenBanco,
} from '@lily/supabase'
import { mxn, mensajeDeError } from '@lily/utils'
import { ErrorMsg, OkMsg, cx } from '../ui'

/**
 * Admin → Facturación → Factura global → «Por periodo»: el resumen de 4 números
 * y el módulo para RESTAR un folio ya facturado antes de timbrar.
 *
 * La casa (15/12): «restar lo ya facturado antes de timbrar la factura global,
 * para no duplicarlo». Como van a seguir facturando desglosado (en Fei, y
 * pronto en ContaDigital), aquí se teclea el folio ya facturado y se saca del
 * global. Reusa la marca de `folios_facturados_externo`.
 *
 *   Factura global = Total de ventas (terminal, transferencia y efectivo) − lo facturado
 *
 * `onCambio` avisa al padre para que recargue su lista y su «Total a facturar».
 */
const NOMBRE_BANCO: Record<string, string> = {
  tarjeta: 'Terminal 1 · Banorte',
  inbursa: 'Terminal 2 · Inbursa',
  transferencia: 'Transferencia',
  efectivo: 'Efectivo',
}

export default function ResumenGlobalPeriodo({
  desde,
  hasta,
  onCambio,
  bancoActivo,
  fuenteResumen,
  fuenteFolios,
  fuenteBanco,
}: {
  desde: string
  hasta: string
  onCambio?: () => void
  /** El banco que se va a timbrar: resalta su renglón en la tabla por banco. */
  bancoActivo?: string
  /** Para el arnés: inyecta los datos sin tocar Supabase. */
  fuenteResumen?: (d: string, h: string) => Promise<ResumenGlobal>
  fuenteFolios?: (d: string, h: string) => Promise<FolioConciliacion[]>
  fuenteBanco?: (d: string, h: string) => Promise<ResumenBanco[]>
}) {
  // Memoizados a propósito (si no, parpadea, como pasó en Conciliación).
  const traerResumen = useMemo(
    () => fuenteResumen ?? ((d: string, h: string) => resumenGlobalPeriodo(sb, d, h)),
    [fuenteResumen],
  )
  const traerFolios = useMemo(
    () => fuenteFolios ?? ((d: string, h: string) => conciliacionPeriodo(sb, d, h)),
    [fuenteFolios],
  )
  const traerBanco = useMemo(
    () => fuenteBanco ?? ((d: string, h: string) => resumenPorBanco(sb, d, h)),
    [fuenteBanco],
  )
  const [resumen, setResumen] = useState<ResumenGlobal | null>(null)
  const [porBanco, setPorBanco] = useState<ResumenBanco[]>([])
  const [restados, setRestados] = useState<FolioConciliacion[]>([])
  const [folioInput, setFolioInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const cargar = useCallback(async () => {
    try {
      const [r, filas, bancos] = await Promise.all([
        traerResumen(desde, hasta),
        traerFolios(desde, hasta),
        traerBanco(desde, hasta),
      ])
      setResumen(r)
      setRestados(filas.filter((f) => f.estado === 'fei'))
      setPorBanco(bancos)
      setError(null)
    } catch (e) {
      setError(mensajeDeError(e))
    }
  }, [desde, hasta, traerResumen, traerFolios, traerBanco])

  useEffect(() => {
    void cargar()
  }, [cargar])

  async function restar() {
    const folio = parseInt(folioInput.trim(), 10)
    if (!Number.isFinite(folio) || folio <= 0) {
      setError('Escribe un número de folio válido.')
      return
    }
    setOcupado(true)
    setOk(null)
    setError(null)
    try {
      await marcarFolioFei(sb, folio)
      setOk(`Folio ${folio} restado del global (ya facturado). No se duplicará.`)
      setFolioInput('')
      await cargar()
      onCambio?.()
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setOcupado(false)
    }
  }

  async function quitar(folio: number) {
    setOcupado(true)
    setOk(null)
    setError(null)
    try {
      await desmarcarFolioFei(sb, folio)
      setOk(`Folio ${folio}: se quitó del restado. Vuelve a contar en el global.`)
      await cargar()
      onCambio?.()
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setOcupado(false)
    }
  }

  const montoRestado = useMemo(() => restados.reduce((s, f) => s + f.total_tarjeta, 0), [restados])

  const NUM = [
    { label: 'Folios del periodo', valor: resumen ? String(resumen.folios_periodo) : '…', fuerte: false },
    { label: 'Total de ventas', valor: resumen ? mxn(resumen.total_ventas) : '…', fuerte: false, nota: 'terminal, transferencia y efectivo' },
    { label: 'Total facturado', valor: resumen ? mxn(resumen.total_facturado) : '…', fuerte: false, nota: 'nominativa · global · Fei' },
    { label: 'Factura global', valor: resumen ? mxn(resumen.total_global) : '…', fuerte: true, nota: 'lo que se timbra' },
  ] as const

  return (
    <div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {NUM.map((n) => (
          <div key={n.label} className={n.fuerte ? 'rounded-sa bg-sa-green/5 border border-sa-green/20 px-4 py-3' : 'px-1'}>
            <p className={cx.label}>{n.label}</p>
            <p className={`font-display ${n.fuerte ? 'text-3xl text-sa-green-deep' : 'text-2xl text-sa-green-ink'}`}>{n.valor}</p>
            {'nota' in n && n.nota && <p className="font-body text-[11px] text-sa-green-ink/45 mt-0.5">{n.nota}</p>}
          </div>
        ))}
      </div>

      {/* Separado por banco: se facturará por banco. */}
      {porBanco.length > 0 && (
        <div className="mt-5 border-t border-sa-green-ink/10 pt-4">
          <p className="font-display text-base text-sa-green-ink mb-1">Por banco</p>
          <p className={`${cx.muted} text-sm mb-3`}>Se factura por banco: así va cada uno al global.</p>
          <div className={cx.tableWrap}>
            <table className={cx.table}>
              <thead>
                <tr className={cx.thead}>
                  <th className={cx.th}>Banco</th>
                  <th className={cx.thNum}>Ventas</th>
                  <th className={cx.thNum}>Facturado</th>
                  <th className={cx.thNum}>Al global</th>
                </tr>
              </thead>
              <tbody>
                {porBanco.map((b) => {
                  const activo = bancoActivo === b.metodo
                  return (
                    <tr key={b.metodo} className={`${cx.tr} ${activo ? 'bg-sa-green/10' : ''}`}>
                      <td className={cx.td}>
                        {activo && <span aria-hidden className="mr-1 text-sa-green">▸</span>}
                        {NOMBRE_BANCO[b.metodo] ?? b.metodo}
                        {activo && <span className="ml-2 text-xs text-sa-green">(se va a timbrar)</span>}
                      </td>
                      <td className={cx.tdNum}>{mxn(b.ventas)}</td>
                      <td className={cx.tdNum}>{b.facturado > 0 ? mxn(b.facturado) : '—'}</td>
                      <td className={`${cx.tdNum} font-display ${activo ? 'text-sa-green' : 'text-sa-green-deep'}`}>{mxn(b.para_global)}</td>
                    </tr>
                  )
                })}
                <tr className="border-t border-sa-green-ink/10 bg-sa-cream-soft/40">
                  <td className={`${cx.td} font-display`}>Total</td>
                  <td className={`${cx.tdNum} font-display`}>{mxn(porBanco.reduce((s, b) => s + b.ventas, 0))}</td>
                  <td className={`${cx.tdNum} font-display`}>{mxn(porBanco.reduce((s, b) => s + b.facturado, 0))}</td>
                  <td className={`${cx.tdNum} font-display text-sa-green-deep`}>{mxn(porBanco.reduce((s, b) => s + b.para_global, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Restar un folio ya facturado, para no duplicarlo al timbrar. */}
      <div className="mt-5 border-t border-sa-green-ink/10 pt-4">
        <p className="font-display text-base text-sa-green-ink mb-1">Restar un folio ya facturado</p>
        <p className={`${cx.muted} text-sm mb-3`}>
          Si un folio de este periodo ya se facturó aparte (Fei, o nominativo), téclealo para sacarlo del global y no duplicarlo.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            inputMode="numeric"
            className={`${cx.input} w-36`}
            placeholder="Folio"
            value={folioInput}
            onChange={(e) => setFolioInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void restar() }}
          />
          <button className={cx.btnPrimary} disabled={ocupado || !folioInput.trim()} onClick={() => void restar()}>
            {ocupado ? '…' : 'Restar del global'}
          </button>
        </div>

        {error && <div className="mt-3"><ErrorMsg>{error}</ErrorMsg></div>}
        {ok && <div className="mt-3"><OkMsg>{ok}</OkMsg></div>}

        {restados.length > 0 && (
          <div className="mt-4">
            <p className={cx.label}>
              Restados en este periodo · {restados.length} folio{restados.length === 1 ? '' : 's'} · {mxn(montoRestado)}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {restados.map((f) => (
                <span key={f.folio} className="inline-flex items-center gap-2 rounded-full bg-sa-mint/15 border border-sa-mint/40 pl-3 pr-1.5 py-1">
                  <span className="font-mono text-xs text-sa-green-ink">#{f.folio} · {mxn(f.total_tarjeta)}</span>
                  <button
                    onClick={() => void quitar(f.folio)}
                    disabled={ocupado}
                    className="font-mono text-[11px] uppercase tracking-wide text-sa-green-deep hover:underline"
                    title="Volver a contar este folio en el global"
                  >
                    quitar
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
