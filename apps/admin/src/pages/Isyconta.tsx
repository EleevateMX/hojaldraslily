import { useEffect, useState } from 'react'
import { sb } from '../lib/sb'
import {
  estadoContaDigital,
  sondearCfdisContaDigital,
  type EstadoContaDigital,
  type SondaCfdis,
} from '@lily/supabase'
import { mensajeDeError } from '@lily/utils'
import { PageHeader, Panel, ErrorMsg, Loading, Chip, cx } from '../ui'

/**
 * Admin → Isyconta: el tablero de ContaDigital para KALALEV HOLDING.
 *
 * De SOLO LECTURA. Junta el estado de la cuenta que la API deja ver con los
 * secretos que ya viven en el proyecto (nunca en el navegador): los **timbres
 * disponibles**, la serie activa, el emisor, el producto fiscal de pan y los
 * clientes dados de alta. Todo sale de la Edge Function `contadigital-cuenta`,
 * que exige gerencia o contabilidad.
 *
 * Abajo, una **sonda** opcional intenta listar las facturas ya emitidas en
 * ContaDigital (las del portal). El manual no documenta ese endpoint, así que
 * puede no estar disponible; si lo está, se enseñan aquí.
 *
 * `fuente*` están para el arnés `mirar/isyconta.html`, que lo pinta sin red.
 */

/** Nombres legibles para los catálogos que devuelve ContaDigital. */
const NOMBRE_CATALOGO: Record<string, string> = {
  Series: 'Series',
  FormasDePago: 'Formas de pago',
  Usos: 'Usos CFDI',
  UsosCFDI: 'Usos CFDI',
  Regimenes: 'Regímenes',
  RegimenesFiscales: 'Regímenes',
  Productos: 'Productos',
  Unidades: 'Unidades',
  Monedas: 'Monedas',
  LugaresExpedicion: 'Lugares de expedición',
}

function Cifra({ valor, etiqueta, tono = 'normal' }: { valor: string; etiqueta: string; tono?: 'normal' | 'alerta' }) {
  return (
    <div className={cx.panelChico}>
      <p className={`font-display leading-none ${tono === 'alerta' ? 'text-sa-green-deep' : 'text-sa-green'} text-3xl sm:text-4xl`}>
        {valor}
      </p>
      <p className={`${cx.label} mt-2`}>{etiqueta}</p>
    </div>
  )
}

function ClavesFiscales({ datos }: { datos: Record<string, unknown> }) {
  const filas = Object.entries(datos ?? {})
  if (filas.length === 0) return <p className={`text-sm ${cx.muted}`}>Sin datos fiscales del producto.</p>
  return (
    <div className={cx.tableWrap}>
      <table className={cx.table}>
        <tbody className={cx.tbody}>
          {filas.map(([k, v]) => (
            <tr key={k} className={cx.tr}>
              <td className={`${cx.td} font-mono text-xs`}>{k}</td>
              <td className={`${cx.td} font-mono text-xs`}>{String(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function Isyconta({
  fuente = () => estadoContaDigital(sb),
  fuenteCfdis = () => sondearCfdisContaDigital(sb),
  embebido = false,
}: {
  fuente?: () => Promise<EstadoContaDigital>
  fuenteCfdis?: () => Promise<SondaCfdis>
  /** Dentro de la página de Facturación: sin el encabezado grande propio. */
  embebido?: boolean
} = {}) {
  const [estado, setEstado] = useState<EstadoContaDigital | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [cfdis, setCfdis] = useState<SondaCfdis | null>(null)
  const [buscando, setBuscando] = useState(false)

  // Buscador de clientes: la lista crece y la casa pidió poder buscarlos.
  const [buscaCliente, setBuscaCliente] = useState('')

  // Una sola vez al montar. `fuente` NO va en las dependencias: con el valor por
  // omisión (`() => estadoContaDigital(sb)`) es una función nueva en cada
  // render, así que ponerla ahí re-dispara el efecto sin parar y el `vivo` del
  // cleanup apaga el `.finally` —el spinner se quedaba en «Consultando…» para
  // siempre—. El arnés no lo veía porque ahí `fuente` llega estable por prop.
  useEffect(() => {
    let vivo = true
    fuente()
      .then((e) => { if (vivo) { setEstado(e); setError(e.ok ? null : (e.error?.mensaje ?? 'ContaDigital no respondió bien.')) } })
      .catch((e) => { if (vivo) setError(mensajeDeError(e)) })
      .finally(() => { if (vivo) setCargando(false) })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function buscarCfdis() {
    setBuscando(true)
    try {
      setCfdis(await fuenteCfdis())
    } catch (e) {
      setCfdis({ ok: false, error: { codigo: 'red', mensaje: mensajeDeError(e) } })
    } finally {
      setBuscando(false)
    }
  }

  if (cargando) return <Loading>Consultando ContaDigital…</Loading>

  const emisor = estado?.emisor
  const sinCreditos = emisor?.creditos != null && emisor.creditos <= 5

  const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  const clientes = estado?.clientes ?? []
  const q = sinAcentos(buscaCliente.trim())
  const clientesFiltrados = q
    ? clientes.filter((c) =>
        sinAcentos(c.razonSocial ?? '').includes(q) ||
        sinAcentos(c.rfc ?? '').includes(q) ||
        sinAcentos(c.regimenFiscal ?? '').includes(q))
    : clientes
  const catalogos = Object.entries(estado?.catalogos ?? {})

  return (
    <div>
      {embebido ? (
        <p className="text-sm text-sa-green-ink/60 mb-5">
          ContaDigital · <b>{emisor?.nombre ?? 'KALALEV HOLDING'}</b>{emisor?.rfc ? <> · {emisor.rfc}</> : null}
        </p>
      ) : (
        <PageHeader
          title="Isyconta"
          subtitle={
            <>ContaDigital · <b>{emisor?.nombre ?? 'KALALEV HOLDING'}</b>{emisor?.rfc ? <> · {emisor.rfc}</> : null}</>
          }
        />
      )}

      {error && (
        <ErrorMsg>
          {error}
          {estado?.faltan?.length ? <> Faltan secretos: {estado.faltan.join(', ')}.</> : null}
        </ErrorMsg>
      )}

      {estado?.ok && (
        <div className="space-y-6">
          {/* Cifras de arriba: lo que se mira de un vistazo. */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Cifra
              valor={emisor?.creditos != null ? String(emisor.creditos) : '—'}
              etiqueta="Timbres disponibles"
              tono={sinCreditos ? 'alerta' : 'normal'}
            />
            <Cifra valor={estado.ambiente === 'pro' ? 'Producción' : (estado.ambiente ?? '—')} etiqueta="Ambiente" />
            <Cifra valor={estado.serie ?? '—'} etiqueta="Serie activa" />
            <Cifra valor={String(estado.clientes?.length ?? 0)} etiqueta="Clientes dados de alta" />
          </div>

          {sinCreditos && (
            <div className="bg-sa-strawberry/15 border border-sa-green-deep/20 text-sa-green-deep px-4 py-3 rounded-sa text-sm">
              Quedan pocos timbres ({emisor?.creditos}). Recarga en ContaDigital antes de que se acaben.
            </div>
          )}

          {/* Emisor */}
          <Panel title="Emisor">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div><p className={cx.label}>Razón social</p><p className="text-sa-green-ink mt-1">{emisor?.nombre ?? '—'}</p></div>
              <div><p className={cx.label}>RFC</p><p className="text-sa-green-ink font-mono mt-1">{emisor?.rfc ?? '—'}</p></div>
              <div><p className={cx.label}>C.P. de expedición</p><p className="text-sa-green-ink font-mono mt-1">{emisor?.cp ?? '—'}</p></div>
              <div><p className={cx.label}>Id empresa</p><p className="text-sa-green-ink font-mono mt-1">{emisor?.id ?? '—'}</p></div>
            </div>
          </Panel>

          {/* Catálogos cargados: señal de que la cuenta está completa. */}
          {catalogos.length > 0 && (
            <Panel title="Catálogos de ContaDigital">
              <div className="flex flex-wrap gap-2">
                {catalogos.map(([k, n]) => (
                  <span
                    key={k}
                    className="inline-flex items-center gap-1.5 rounded-full border border-sa-green-ink/12 bg-sa-cream-soft px-3 py-1 text-sm"
                  >
                    <span className="text-sa-green-ink/70">{NOMBRE_CATALOGO[k] ?? k}</span>
                    <span className="font-mono font-semibold text-sa-green-ink">{n}</span>
                  </span>
                ))}
              </div>
            </Panel>
          )}

          {/* Producto fiscal */}
          <Panel title="Producto fiscal (pan)">
            {estado.producto ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <div><p className={cx.label}>Clave SAT</p><p className="text-sa-green-ink font-mono mt-1">{String(estado.producto.claveSat ?? '—')}</p></div>
                  <div><p className={cx.label}>Unidad</p><p className="text-sa-green-ink font-mono mt-1">{String(estado.producto.fiscal?.ClaveSatUnidad ?? estado.producto.fiscal?.ClaveSATUnidad ?? '—')}</p></div>
                  <div><p className={cx.label}>Id producto</p><p className="text-sa-green-ink font-mono mt-1">{String(estado.producto.id ?? '—')}</p></div>
                  <div className="flex items-center gap-2">
                    <span className={cx.label}>IVA</span>
                    <Chip tone={estado.producto.tasaCero ? 'si' : 'no'}>
                      {estado.producto.tasaCero ? 'Tasa 0%' : 'Revisar (¿Exento?)'}
                    </Chip>
                  </div>
                </div>
                <details>
                  <summary className={`${cx.label} cursor-pointer`}>Ver detalle fiscal</summary>
                  <div className="mt-2"><ClavesFiscales datos={estado.producto.fiscal ?? {}} /></div>
                </details>
                {!estado.producto.tasaCero && (
                  <p className="text-xs text-sa-green-ink/70">
                    Si dice «Exento», corrígelo en <b>Facturación → Producto fiscal — Tasa 0%</b>.
                  </p>
                )}
              </div>
            ) : (
              <p className={`text-sm ${cx.muted}`}>No encontré el producto genérico de pan en ContaDigital.</p>
            )}
          </Panel>

          {/* Clientes: con buscador, porque la lista crece. */}
          <Panel title={`Clientes en ContaDigital (${clientes.length})`}>
            {clientes.length > 0 ? (
              <>
                <div className="relative mb-3 max-w-sm">
                  <input
                    value={buscaCliente}
                    onChange={(e) => setBuscaCliente(e.target.value)}
                    placeholder="Buscar por nombre, RFC o régimen…"
                    className={cx.input}
                  />
                  {buscaCliente && (
                    <button
                      onClick={() => setBuscaCliente('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-sa-green-ink/40 hover:text-sa-green-ink text-lg leading-none"
                      aria-label="Limpiar búsqueda"
                    >
                      ×
                    </button>
                  )}
                </div>
                {clientesFiltrados.length > 0 ? (
                  <>
                    {buscaCliente && (
                      <p className={`${cx.label} mb-2`}>{clientesFiltrados.length} de {clientes.length}</p>
                    )}
                    <div className={`${cx.tableWrap} max-h-[28rem] overflow-y-auto`}>
                      <table className={cx.table}>
                        <thead className={cx.thead}>
                          <tr>
                            <th className={cx.th}>Razón social</th>
                            <th className={cx.th}>RFC</th>
                            <th className={cx.th}>Régimen</th>
                            <th className={cx.th}>Uso CFDI</th>
                            <th className={cx.th}>C.P.</th>
                          </tr>
                        </thead>
                        <tbody className={cx.tbody}>
                          {clientesFiltrados.map((c) => (
                            <tr key={c.id} className={cx.tr}>
                              <td className={cx.td}>{c.razonSocial}</td>
                              <td className={`${cx.td} font-mono text-xs`}>{c.rfc}</td>
                              <td className={`${cx.td} font-mono text-xs`}>{c.regimenFiscal ?? '—'}</td>
                              <td className={`${cx.td} font-mono text-xs`}>{c.usoCFDI ?? '—'}</td>
                              <td className={`${cx.td} font-mono text-xs`}>{c.cp ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <p className={`text-sm ${cx.muted}`}>Ningún cliente coincide con «{buscaCliente}».</p>
                )}
              </>
            ) : (
              <p className={`text-sm ${cx.muted}`}>Aún no hay clientes dados de alta.</p>
            )}
          </Panel>

          {/* Facturas emitidas en ContaDigital (sonda) */}
          <Panel title="Facturas emitidas en ContaDigital">
            <p className="text-xs text-sa-green-ink/70 mb-3">
              Intenta leer las facturas ya emitidas en ContaDigital —incluidas las hechas en el portal—. El manual no
              documenta este listado, así que puede no estar disponible por la API.
            </p>
            <button className={cx.btnSec} disabled={buscando} onClick={() => void buscarCfdis()}>
              {buscando ? 'Buscando…' : 'Buscar facturas emitidas'}
            </button>

            {cfdis && !cfdis.ok && (
              <p className="text-sm text-sa-green-deep mt-3">{cfdis.error?.mensaje ?? 'No se pudo consultar.'}</p>
            )}

            {cfdis?.ok && cfdis.disponible && (
              <div className="mt-4 space-y-2">
                <p className={cx.label}>
                  Disponible por la API · {cfdis.total} facturas <span className="font-mono">({cfdis.ruta})</span>
                </p>
                <pre className="bg-sa-cream-soft rounded-sa p-3 text-xs overflow-x-auto max-h-96">
                  {JSON.stringify(cfdis.muestra, null, 2)}
                </pre>
              </div>
            )}

            {cfdis?.ok && cfdis.disponible === false && (
              <div className="mt-4 space-y-2">
                <p className="text-sm text-sa-green-ink/70">
                  La API no deja listar las facturas emitidas (ninguna ruta probada contestó una lista). Para conciliar
                  contra el portal, exporta los XML desde ContaDigital.
                </p>
                {cfdis.intentos && (
                  <details>
                    <summary className={`${cx.label} cursor-pointer`}>Ver qué se probó</summary>
                    <div className={`${cx.tableWrap} mt-2`}>
                      <table className={cx.table}>
                        <tbody className={cx.tbody}>
                          {cfdis.intentos.map((i) => (
                            <tr key={i.ruta} className={cx.tr}>
                              <td className={`${cx.td} font-mono text-xs`}>{i.ruta}</td>
                              <td className={`${cx.td} font-mono text-xs`}>{i.resultado}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  )
}
