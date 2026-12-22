import { useEffect, useMemo, useState } from 'react'
import { sb } from '../lib/sb'
import {
  desgloseVentasPeriodo, periodoCobertura, folioConPago,
  type DesgloseMetodo, type CoberturaPeriodo, type FolioConPago,
} from '@lily/supabase'
import { mxn, mensajeDeError } from '@lily/utils'
import { Loading, ErrorMsg, Panel, Field, cx } from '../ui'

/**
 * Admin → Facturación → «Desglose por método».
 *
 * La contadora lo pidió: antes de timbrar al SAT, ver de un periodo cuánto
 * entró por CADA forma de pago —Efectivo, Terminal 1 (Banorte), Terminal 2
 * (Inbursa) y Transferencia— para saber qué declarar conforme a sus ingresos.
 *
 * Y el importe a timbrar puede ser de UNO O VARIOS métodos: marca las casillas
 * de las formas de pago que quiere (hoy solo efectivo, mañana efectivo +
 * transferencia, o todo), se suman, y ese total se lleva al «Monto manual» con
 * las fechas y una descripción que dice de qué métodos es. Reusa el único
 * camino que hoy declara efectivo; no toca la global automática de tarjeta.
 *
 * Es SOLO LECTURA: aquí no se timbra nada, solo se arma el importe.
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
/** El nombre corto para la descripción del CFDI («Ventas en efectivo del…»). */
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

/** «efectivo», «efectivo y transferencia», «efectivo, Terminal 2 y transferencia». */
function etiquetaMetodos(keys: string[]): string {
  const nombres = keys.map((k) => NOMBRE_CORTO[k] ?? NOMBRE_METODO[k] ?? k)
  if (nombres.length === 0) return ''
  if (nombres.length === 1) return nombres[0]
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
}

export default function FacturacionDesglose({
  fuente = (d: string, h: string) => desgloseVentasPeriodo(sb, d, h),
  fuenteCobertura = (d: string, h: string) => periodoCobertura(sb, d, h),
  fuenteFolio = (f: number) => folioConPago(sb, f),
  /** Lleva el importe de los métodos marcados al «Monto manual», con todo puesto. */
  alTimbrarManual,
}: {
  fuente?: (desde: string, hasta: string) => Promise<DesgloseMetodo[]>
  fuenteCobertura?: (desde: string, hasta: string) => Promise<CoberturaPeriodo | null>
  fuenteFolio?: (folio: number) => Promise<FolioConPago | null>
  alTimbrarManual?: (a: { desde: string; hasta: string; total: number; etiqueta: string }) => void
} = {}) {
  const [desde, setDesde] = useState(inicioDeMes)
  const [hasta, setHasta] = useState(hoyMerida)
  const [filas, setFilas] = useState<DesgloseMetodo[]>([])
  const [cobertura, setCobertura] = useState<CoberturaPeriodo | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Qué métodos están marcados para timbrar. Se arma el importe sumando estos.
  const [sel, setSel] = useState<Set<string>>(new Set())

  // Buscar un folio: su total y con qué se pagó (una o varias partes).
  const [folioBuscar, setFolioBuscar] = useState('')
  const [folioRes, setFolioRes] = useState<FolioConPago | null>(null)
  const [folioMsg, setFolioMsg] = useState<string | null>(null)
  const [buscandoFolio, setBuscandoFolio] = useState(false)

  async function buscarFolio() {
    const n = parseInt(folioBuscar.trim(), 10)
    if (!Number.isFinite(n) || n <= 0) { setFolioMsg('Escribe un número de folio.'); setFolioRes(null); return }
    setBuscandoFolio(true); setFolioMsg(null)
    try {
      const r = await fuenteFolio(n)
      if (!r) { setFolioRes(null); setFolioMsg(`No existe el folio #${n}.`) }
      else { setFolioRes(r); setFolioMsg(null) }
    } catch (e) {
      setFolioRes(null); setFolioMsg(mensajeDeError(e))
    } finally {
      setBuscandoFolio(false)
    }
  }

  async function cargar() {
    if (hasta < desde) { setError('El fin del periodo es antes del inicio.'); return }
    setCargando(true); setError(null)
    try {
      const [ds, cob] = await Promise.all([fuente(desde, hasta), fuenteCobertura(desde, hasta)])
      setFilas(ds); setCobertura(cob)
      // Al cambiar de periodo, se borra la selección: los importes son otros.
      setSel(new Set())
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setCargando(false)
    }
  }
  useEffect(() => { void cargar() }, [desde, hasta]) // eslint-disable-line react-hooks/exhaustive-deps

  const total = useMemo(() => filas.reduce((s, f) => s + Number(f.importe), 0), [filas])
  const totalSel = useMemo(
    () => filas.filter((f) => sel.has(f.metodo)).reduce((s, f) => s + Number(f.importe), 0),
    [filas, sel],
  )
  const etiquetaSel = useMemo(
    () => etiquetaMetodos(filas.filter((f) => sel.has(f.metodo)).map((f) => f.metodo)),
    [filas, sel],
  )
  function toggle(m: string) {
    setSel((prev) => {
      const n = new Set(prev)
      if (n.has(m)) n.delete(m); else n.add(m)
      return n
    })
  }
  const todosMarcados = filas.length > 0 && sel.size === filas.length

  // Quincenas y mes, los recortes que de verdad usa (el primero a revisar es la
  // 1ª quincena de diciembre, en efectivo).
  const mes = hoyMerida().slice(0, 7)
  const atajos: [string, string, string][] = [
    [`${mes}-01`, `${mes}-15`, '1ª quincena'],
    [`${mes}-16`, hoyMerida(), '2ª quincena'],
    [inicioDeMes(), hoyMerida(), 'Este mes'],
  ]

  const seleccionable = !!alTimbrarManual

  return (
    <div className="space-y-4">
      {/* Buscar un folio: su total y con qué se pagó, parte por parte. */}
      <Panel>
        <p className={cx.label}>Buscar un folio</p>
        <p className={`mb-2 text-sm ${cx.muted}`}>Teclea un folio y ve su total y con qué se pagó.</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Folio #">
            <input
              type="number"
              inputMode="numeric"
              min={1}
              value={folioBuscar}
              onChange={(e) => setFolioBuscar(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void buscarFolio() }}
              placeholder="2572"
              className={cx.input}
            />
          </Field>
          <button className={cx.btnPrimary} disabled={buscandoFolio} onClick={() => void buscarFolio()}>
            {buscandoFolio ? 'Buscando…' : 'Buscar'}
          </button>
        </div>

        {folioMsg && <p className={`mt-2 text-sm ${cx.muted}`}>{folioMsg}</p>}

        {folioRes && (
          <div className="mt-3 rounded-sa border border-sa-green-ink/15 bg-white p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-xl text-sa-green-ink">
                Folio #{folioRes.folio}
                {folioRes.cancelada && (
                  <span className="ml-2 text-sm font-body text-sa-green-deep">· CANCELADA</span>
                )}
              </p>
              <p className="font-display text-2xl text-sa-green-ink">{mxn(folioRes.total)}</p>
            </div>
            <p className={`text-sm ${cx.muted}`}>
              {folioRes.fecha} · {folioRes.hora} · {folioRes.canal}
            </p>

            <p className={`${cx.label} mt-3`}>Con qué se pagó</p>
            {folioRes.partes.length === 0 ? (
              <p className={`text-sm ${cx.muted}`}>Sin pago vigente (sin cobrar o cancelado).</p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {folioRes.partes.map((p, i) => (
                    <tr key={`${p.metodo}-${i}`} className="border-t border-sa-green-ink/10">
                      <td className="py-1.5">{NOMBRE_METODO[p.metodo] ?? p.metodo}</td>
                      <td className="py-1.5 text-right font-semibold">{mxn(p.importe)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </Panel>

      <div className="rounded-sa border border-sa-green-ink/15 bg-sa-cream-soft px-4 py-3 text-sm text-sa-green-ink">
        <b>Informativo.</b> Aquí ves cuánto entró por cada forma de pago en el periodo.
        Para la vía normal —<b>folio por folio y por banco, Efectivo incluido</b>— usa
        <b> Factura global → Por periodo</b> y elige el banco. Este desglose es el atajo para
        sumar <b>varias</b> formas de pago en un solo monto manual: márcalas y súmalas con el
        botón de abajo (ese importe va al «Monto manual», sin amparar folios, así que no mezcles
        el mismo periodo con la vía por banco para no timbrarlo dos veces).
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
            <>
              <div className={cx.tableWrap}>
                <table className={cx.table}>
                  <thead className={cx.thead}>
                    <tr>
                      {seleccionable && (
                        <th className={cx.th}>
                          <label className="flex items-center gap-2 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={todosMarcados}
                              onChange={() => setSel(todosMarcados ? new Set() : new Set(filas.map((f) => f.metodo)))}
                              className="h-4 w-4 accent-sa-green"
                            />
                            <span>Timbrar</span>
                          </label>
                        </th>
                      )}
                      <th className={cx.th}>Forma de pago</th>
                      <th className={cx.thNum}>Notas</th>
                      <th className={cx.th}>Folios</th>
                      <th className={cx.thNum}>Importe</th>
                    </tr>
                  </thead>
                  <tbody className={cx.tbody}>
                    {filas.map((f) => {
                      const marcada = sel.has(f.metodo)
                      return (
                        <tr
                          key={f.metodo}
                          className={`${cx.tr} ${seleccionable ? 'cursor-pointer' : ''} ${marcada ? 'bg-sa-green/5' : ''}`}
                          onClick={seleccionable ? () => toggle(f.metodo) : undefined}
                        >
                          {seleccionable && (
                            <td className={cx.td}>
                              <input
                                type="checkbox"
                                checked={marcada}
                                onChange={() => toggle(f.metodo)}
                                onClick={(e) => e.stopPropagation()}
                                className="h-4 w-4 accent-sa-green"
                              />
                            </td>
                          )}
                          <td className={cx.td}>{NOMBRE_METODO[f.metodo] ?? f.metodo}</td>
                          <td className={cx.tdNum}>{f.notas}</td>
                          <td className={`${cx.td} font-mono text-xs`}>{rangoFolios(f)}</td>
                          <td className={`${cx.tdNum} font-semibold`}>{mxn(f.importe)}</td>
                        </tr>
                      )
                    })}
                    <tr className="bg-sa-cream-soft font-semibold">
                      {seleccionable && <td className={cx.td}></td>}
                      <td className={cx.td}>Total del periodo</td>
                      <td className={cx.tdNum}>{cobertura?.notas ?? ''}</td>
                      <td className={cx.td}></td>
                      <td className={cx.tdNum}>{mxn(total)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Barra de selección: lo marcado se suma y se lleva al Monto manual. */}
              {seleccionable && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-sa border border-sa-green-ink/15 bg-white px-4 py-3">
                  <div>
                    <p className={cx.label}>Importe a timbrar (lo marcado)</p>
                    <p className="font-display text-2xl text-sa-green-ink">
                      {mxn(totalSel)}
                      {etiquetaSel && <span className={`ml-2 text-sm font-body ${cx.muted}`}>· {etiquetaSel}</span>}
                    </p>
                  </div>
                  <button
                    className={cx.btnPrimary}
                    disabled={sel.size === 0}
                    onClick={() => alTimbrarManual!({ desde, hasta, total: totalSel, etiqueta: etiquetaSel })}
                    title="Lleva este importe al «Monto manual» con las fechas y la descripción ya puestas"
                  >
                    Timbrar lo marcado →
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
