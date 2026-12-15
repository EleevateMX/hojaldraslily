import { useCallback, useEffect, useMemo, useState } from 'react'
import { sb } from '../lib/sb'
import {
  conciliacionPeriodo, marcarFolioFei, desmarcarFolioFei,
  type FolioConciliacion, type EstadoFacturacion,
} from '@lily/supabase'
import { mxn, mensajeDeError } from '@lily/utils'
import { Loading, ErrorMsg, OkMsg, Panel, Field, Chip, cx } from '../ui'

/**
 * Admin → Facturación → «Conciliación (Fei)».
 *
 * ContaDigital manda. Mientras se gastan los timbres de Fei, algunos folios se
 * facturan en Fei (fuera del sistema). Aquí, folio por folio de un periodo, se
 * ve su método y su estado de facturación, y se **marca lo que ya se facturó en
 * Fei** para que el global de ContaDigital deje de contarlo (si no, saldría
 * doble). Y vigila que **todo lo de terminal quede facturado**.
 *
 * `fuente*` están para el arnés de `mirar/facturacion-conciliacion.html`.
 */

const ZONA = 'America/Merida'
const hoyMerida = () => new Date().toLocaleDateString('en-CA', { timeZone: ZONA })
const inicioDeMes = () => `${hoyMerida().slice(0, 7)}-01`

const NOMBRE_METODO: Record<string, string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Terminal 1 (Banorte)',
  inbursa: 'Terminal 2 (Inbursa)',
  transferencia: 'Transferencia',
  rappi: 'Rappi',
  clip: 'Clip',
  cortesia: 'Cortesía',
  otro: 'Otro',
}
const bonito = (metodos: string) =>
  metodos.split(',').map((m) => NOMBRE_METODO[m.trim()] ?? m.trim()).join(' · ')

const ESTADO: Record<EstadoFacturacion, { texto: string; tono: 'si' | 'no' | 'neutral' }> = {
  fei: { texto: 'Facturada en Fei', tono: 'si' },
  nominativa: { texto: 'Nominativa (ContaDigital)', tono: 'neutral' },
  global: { texto: 'Ya en un global', tono: 'neutral' },
  sin_facturar: { texto: 'Sin facturar', tono: 'no' },
}

type FiltroMetodo = 'todos' | 'efectivo' | 'tarjeta' | 'inbursa' | 'transferencia'

export default function FacturacionConciliacion({
  fuente,
}: {
  /** Para el arnés: inyecta los folios sin tocar Supabase. */
  fuente?: (desde: string, hasta: string) => Promise<FolioConciliacion[]>
}) {
  // `useMemo` a propósito: sin esto `traer` se recreaba en cada render, y como
  // `cargar` depende de él, el `useEffect([cargar])` se disparaba sin parar
  // —relectura tras relectura— y la pantalla PARPADEABA.
  const traer = useMemo(
    () => fuente ?? ((d: string, h: string) => conciliacionPeriodo(sb, d, h)),
    [fuente],
  )

  const [desde, setDesde] = useState(inicioDeMes)
  const [hasta, setHasta] = useState(hoyMerida)
  const [filas, setFilas] = useState<FolioConciliacion[]>([])
  const [metodo, setMetodo] = useState<FiltroMetodo>('todos')
  const [soloTerminalSinFacturar, setSoloTerminalSinFacturar] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)

  const cargar = useCallback(async () => {
    setCargando(true)
    try {
      setFilas(await traer(desde, hasta))
      setError(null)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setCargando(false)
    }
  }, [desde, hasta, traer])

  useEffect(() => {
    void cargar()
  }, [cargar])

  async function alternar(f: FolioConciliacion) {
    setOcupado(f.folio)
    setOk(null)
    try {
      if (f.estado === 'fei') {
        await desmarcarFolioFei(sb, f.folio)
        setOk(`Folio ${f.folio}: se quitó la marca de Fei. Vuelve a contar en el global.`)
      } else {
        await marcarFolioFei(sb, f.folio)
        setOk(`Folio ${f.folio}: marcado como facturado en Fei. Se descuenta del global.`)
      }
      await cargar()
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setOcupado(null)
    }
  }

  const visibles = useMemo(() => {
    return filas.filter((f) => {
      if (metodo !== 'todos' && !f.metodos.split(',').map((m) => m.trim()).includes(metodo)) return false
      if (soloTerminalSinFacturar && !(f.total_tarjeta > 0 && f.estado === 'sin_facturar')) return false
      return true
    })
  }, [filas, metodo, soloTerminalSinFacturar])

  // La regla de la casa: todo lo de terminal se factura. Lo que falta, en rojo.
  const terminalSinFacturar = useMemo(
    () => filas.filter((f) => f.total_tarjeta > 0 && f.estado === 'sin_facturar'),
    [filas],
  )
  const montoTerminalSinFacturar = terminalSinFacturar.reduce((s, f) => s + f.total_tarjeta, 0)
  const enFei = filas.filter((f) => f.estado === 'fei')
  const montoFei = enFei.reduce((s, f) => s + f.total_tarjeta, 0)

  return (
    <div className="space-y-5">
      <Panel>
        <p className={`${cx.muted} text-sm mb-4`}>
          ContaDigital manda. Lo que ya se facturó en <b>Fei</b> márcalo aquí para que el{' '}
          <b>global</b> del periodo deje de contarlo. El global factura la parte de <b>terminal</b>{' '}
          (tarjeta) de cada folio; lo de efectivo se declara aparte.
        </p>
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Desde"><input type="date" className={cx.input} value={desde} onChange={(e) => setDesde(e.target.value)} /></Field>
          <Field label="Hasta"><input type="date" className={cx.input} value={hasta} onChange={(e) => setHasta(e.target.value)} /></Field>
          <Field label="Método">
            <select className={cx.input} value={metodo} onChange={(e) => setMetodo(e.target.value as FiltroMetodo)}>
              <option value="todos">Todos</option>
              <option value="efectivo">Efectivo</option>
              <option value="tarjeta">Terminal 1 (Banorte)</option>
              <option value="inbursa">Terminal 2 (Inbursa)</option>
              <option value="transferencia">Transferencia</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm text-sa-green-ink pb-2 cursor-pointer">
            <input type="checkbox" checked={soloTerminalSinFacturar} onChange={(e) => setSoloTerminalSinFacturar(e.target.checked)} />
            Solo terminal sin facturar
          </label>
        </div>
      </Panel>

      {error && <ErrorMsg>{error}</ErrorMsg>}
      {ok && <OkMsg>{ok}</OkMsg>}

      {/* Lo que la casa vigila: nada de terminal sin facturar. */}
      {terminalSinFacturar.length > 0 && (
        <div className="rounded-sa bg-sa-green-deep/10 border-l-4 border-sa-green-deep px-5 py-4">
          <p className="font-display text-lg text-sa-green-ink">
            {terminalSinFacturar.length} folio{terminalSinFacturar.length === 1 ? '' : 's'} de terminal sin facturar · {mxn(montoTerminalSinFacturar)}
          </p>
          <p className={`${cx.muted} text-sm mt-0.5`}>
            Todo lo de terminal se factura: o entra al global, o se marca como facturado en Fei.
          </p>
        </div>
      )}

      {enFei.length > 0 && (
        <p className="text-sm text-sa-green-ink/70">
          <b>{enFei.length}</b> folio{enFei.length === 1 ? '' : 's'} marcado{enFei.length === 1 ? '' : 's'} en Fei ·{' '}
          <b>{mxn(montoFei)}</b> que el global ya no cuenta.
        </p>
      )}

      {cargando ? (
        <Loading>Cargando la conciliación…</Loading>
      ) : visibles.length === 0 ? (
        <Panel><p className={cx.muted}>No hay folios con ese filtro en el periodo.</p></Panel>
      ) : (
        <div className={cx.tableWrap}>
          <table className={cx.table}>
            <thead>
              <tr className={cx.thead}>
                <th className={cx.th}>Folio</th>
                <th className={cx.th}>Día · hora</th>
                <th className={cx.th}>Método</th>
                <th className={cx.thNum}>Total nota</th>
                <th className={cx.thNum}>Terminal</th>
                <th className={cx.th}>Estado</th>
                <th className={cx.th}></th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((f) => {
                const est = ESTADO[f.estado]
                const puedeMarcar = f.estado === 'sin_facturar' || f.estado === 'fei'
                return (
                  <tr key={f.folio} className={cx.tr}>
                    <td className={`${cx.td} font-mono`}>#{f.folio}</td>
                    <td className={cx.td}>{f.fecha} · {f.hora}</td>
                    <td className={cx.td}>{bonito(f.metodos)}</td>
                    <td className={cx.tdNum}>{mxn(f.total)}</td>
                    <td className={cx.tdNum}>{f.total_tarjeta > 0 ? mxn(f.total_tarjeta) : '—'}</td>
                    <td className={cx.td}><Chip tone={est.tono}>{est.texto}</Chip></td>
                    <td className={cx.td}>
                      {puedeMarcar ? (
                        <button
                          onClick={() => void alternar(f)}
                          disabled={ocupado === f.folio}
                          className={f.estado === 'fei' ? cx.btnSec : cx.btnPrimary}
                        >
                          {ocupado === f.folio ? '…' : f.estado === 'fei' ? 'Quitar Fei' : 'Marcar Fei'}
                        </button>
                      ) : (
                        <span className={`${cx.muted} text-xs`}>—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
