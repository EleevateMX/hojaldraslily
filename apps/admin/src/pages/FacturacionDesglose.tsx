import { useEffect, useMemo, useState } from 'react'
import { sb } from '../lib/sb'
import {
  desgloseVentasPeriodo, periodoCobertura,
  type DesgloseMetodo, type CoberturaPeriodo,
} from '@lily/supabase'
import { mxn, mensajeDeError } from '@lily/utils'
import { Loading, ErrorMsg, Panel, Field, cx } from '../ui'

/**
 * Admin → Facturación → «Desglose (informativo)».
 *
 * La contadora lo pidió: antes de timbrar al SAT, ver de un periodo cuánto
 * entró por CADA forma de pago —Efectivo, Terminal 1 (Banorte), Terminal 2
 * (Inbursa) y Transferencia— para saber qué declarar conforme a sus ingresos.
 *
 * Es SOLO LECTURA: no timbra nada. La factura global automática (por día o por
 * periodo) ampara solo lo cobrado con tarjeta; el efectivo se timbra aparte,
 * hoy por el «Monto manual» (el botón de cada renglón lleva allá con el importe
 * y las fechas ya puestos). Por eso esta pantalla separa una cosa de la otra.
 *
 * `fuente*` están para el arnés de `mirar/facturacion-desglose.html`.
 */

const ZONA = 'America/Merida'
const hoyMerida = () => new Date().toLocaleDateString('en-CA', { timeZone: ZONA })
const inicioDeMes = () => `${hoyMerida().slice(0, 7)}-01`

/** El nombre bonito de cada método, como lo entiende la contadora. */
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
/** Los que de verdad declara como ingreso (para el atajo de timbrar). */
const NOMBRE_CORTO: Record<string, string> = {
  efectivo: 'efectivo',
  tarjeta: 'Terminal 1',
  inbursa: 'Terminal 2',
  transferencia: 'transferencia',
  rappi: 'Rappi',
}

function rangoFolios(d: DesgloseMetodo): string {
  if (d.primera_nota == null) return '—'
  if (d.ultima_nota == null || d.primera_nota === d.ultima_nota) return `#${d.primera_nota}`
  return `#${d.primera_nota} a #${d.ultima_nota}`
}

export default function FacturacionDesglose({
  fuente = (d: string, h: string) => desgloseVentasPeriodo(sb, d, h),
  fuenteCobertura = (d: string, h: string) => periodoCobertura(sb, d, h),
  /** Para timbrar el importe de un método como «Monto manual», con todo puesto. */
  alTimbrarManual,
}: {
  fuente?: (desde: string, hasta: string) => Promise<DesgloseMetodo[]>
  fuenteCobertura?: (desde: string, hasta: string) => Promise<CoberturaPeriodo | null>
  alTimbrarManual?: (a: { desde: string; hasta: string; total: number; metodo: string; nombre: string }) => void
} = {}) {
  const [desde, setDesde] = useState(inicioDeMes)
  const [hasta, setHasta] = useState(hoyMerida)
  const [filas, setFilas] = useState<DesgloseMetodo[]>([])
  const [cobertura, setCobertura] = useState<CoberturaPeriodo | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function cargar() {
    if (hasta < desde) { setError('El fin del periodo es antes del inicio.'); return }
    setCargando(true); setError(null)
    try {
      const [ds, cob] = await Promise.all([fuente(desde, hasta), fuenteCobertura(desde, hasta)])
      setFilas(ds); setCobertura(cob)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setCargando(false)
    }
  }
  useEffect(() => { void cargar() }, [desde, hasta]) // eslint-disable-line react-hooks/exhaustive-deps

  const total = useMemo(() => filas.reduce((s, f) => s + Number(f.importe), 0), [filas])

  // Quincenas y mes, los recortes que de verdad usa (el primero a revisar es la
  // 1ª quincena de diciembre, en efectivo).
  const mes = hoyMerida().slice(0, 7)
  const atajos: [string, string, string][] = [
    [`${mes}-01`, `${mes}-15`, '1ª quincena'],
    [`${mes}-16`, hoyMerida(), '2ª quincena'],
    [inicioDeMes(), hoyMerida(), 'Este mes'],
  ]

  return (
    <div className="space-y-4">
      <div className="rounded-sa border border-sa-green-ink/15 bg-sa-cream-soft px-4 py-3 text-sm text-sa-green-ink">
        <b>Informativo.</b> Aquí ves cuánto entró por cada forma de pago en el periodo, para saber
        qué timbrar. No timbra nada. Recuerda: la factura <b>global</b> ampara solo lo de tarjeta
        (Terminal 1 y 2); el <b>efectivo</b> se timbra aparte, con el botón de cada renglón (va al
        «Monto manual» con el importe y las fechas ya puestos).
      </div>

      <Panel>
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Desde">
            <input type="date" value={desde} max={hasta || hoyMerida()} onChange={(e) => setDesde(e.target.value)} className={cx.input} />
          </Field>
          <Field label="Hasta">
            <input type="date" value={hasta} max={hoyMerida()} onChange={(e) => setHasta(e.target.value)} className={cx.input} />
          </Field>
          <div className="flex flex-wrap gap-2">
            {atajos.map(([d, h, label]) => (
              <button
                key={label}
                type="button"
                onClick={() => { setDesde(d); setHasta(h) }}
                aria-pressed={desde === d && hasta === h}
                className={`rounded-sa px-3 py-1.5 text-sm ${desde === d && hasta === h ? 'bg-sa-green text-sa-cream-paper' : 'bg-sa-cream-soft text-sa-green-ink'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </Panel>

      {error && <ErrorMsg>{error}</ErrorMsg>}

      {cargando ? (
        <Loading>Cargando…</Loading>
      ) : (
        <>
          {/* De qué nota a qué nota abarca el periodo (todas las formas de pago). */}
          {cobertura && cobertura.primera_nota != null ? (
            <Panel>
              <p className={cx.label}>Este periodo abarca</p>
              <p className="font-display text-xl text-sa-green-ink">
                de la nota <b>#{cobertura.primera_nota}</b> a la <b>#{cobertura.ultima_nota}</b>
                {' '}· {cobertura.notas} nota{cobertura.notas === 1 ? '' : 's'} · {mxn(cobertura.total)} en total
              </p>
              {(cobertura.ya_amparadas > 0 || cobertura.ya_nominadas > 0) && (
                <p className={`text-xs ${cx.muted} mt-1`}>
                  {cobertura.ya_amparadas > 0 && <>{cobertura.ya_amparadas} ya amparada(s) por una global. </>}
                  {cobertura.ya_nominadas > 0 && <>{cobertura.ya_nominadas} ya facturada(s) a un cliente.</>}
                </p>
              )}
            </Panel>
          ) : (
            <Panel><p className={`text-sm ${cx.muted}`}>No hay ventas en ese periodo.</p></Panel>
          )}

          {filas.length > 0 && (
            <div className={cx.tableWrap}>
              <table className={cx.table}>
                <thead className={cx.thead}>
                  <tr>
                    <th className={cx.th}>Forma de pago</th>
                    <th className={cx.thNum}>Notas</th>
                    <th className={cx.th}>Folios</th>
                    <th className={cx.thNum}>Importe</th>
                    {alTimbrarManual && <th className={cx.th}></th>}
                  </tr>
                </thead>
                <tbody className={cx.tbody}>
                  {filas.map((f) => (
                    <tr key={f.metodo} className={cx.tr}>
                      <td className={cx.td}>{NOMBRE_METODO[f.metodo] ?? f.metodo}</td>
                      <td className={cx.tdNum}>{f.notas}</td>
                      <td className={`${cx.td} font-mono text-xs`}>{rangoFolios(f)}</td>
                      <td className={`${cx.tdNum} font-semibold`}>{mxn(f.importe)}</td>
                      {alTimbrarManual && (
                        <td className={cx.td}>
                          {NOMBRE_CORTO[f.metodo] && (
                            <button
                              className={cx.btnSec}
                              onClick={() => alTimbrarManual({
                                desde, hasta, total: Number(f.importe),
                                metodo: f.metodo, nombre: NOMBRE_CORTO[f.metodo],
                              })}
                              title={`Llena el «Monto manual» con ${mxn(f.importe)} de ${NOMBRE_CORTO[f.metodo]} para este periodo`}
                            >
                              Timbrar este importe →
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                  <tr className="bg-sa-cream-soft font-semibold">
                    <td className={cx.td}>Total del periodo</td>
                    <td className={cx.tdNum}>{cobertura?.notas ?? ''}</td>
                    <td className={cx.td}></td>
                    <td className={cx.tdNum}>{mxn(total)}</td>
                    {alTimbrarManual && <td className={cx.td}></td>}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}
