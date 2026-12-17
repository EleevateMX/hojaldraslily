import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { sb } from '../lib/sb'
import {
  ventasDelDia, ventasDelPeriodo, facturasListar, detalleDeFactura,
  timbrarGlobal, timbrarPeriodo, timbrarManual, timbrarPrefactura, cancelarFacturaGlobal,
  type VentaDelDia, type VentaDelPeriodo, type FacturaGlobal,
  type ResultadoTimbrado, type PeriodicidadGlobal, type DetalleFactura, type ResultadoCancelacion,
} from '@lily/supabase'
import { mxn, mensajeDeError } from '@lily/utils'
import { periodoCobertura, type CoberturaPeriodo } from '@lily/supabase'
import { PageHeader, Loading, ErrorMsg, OkMsg, Panel, Field, Chip, cx } from '../ui'
import FacturacionCliente from './FacturacionCliente'
import FacturacionDesglose from './FacturacionDesglose'
import ResumenGlobalPeriodo from './ResumenGlobalPeriodo'
import ProductoFiscalTasaCero from './ProductoFiscalTasaCero'
import Isyconta from './Isyconta'

/**
 * Admin → Facturación: la factura GLOBAL con ContaDigital (Isyconta), en tres
 * formas (sub-switch dentro de «global»):
 *
 *   * **Por día** — un día, un renglón por folio real. Lo normal.
 *   * **Por periodo** — un rango de fechas: suma los folios reales del rango.
 *     El total lo sigue poniendo el servidor.
 *   * **Monto manual** — la contadora teclea el importe de un periodo. Es el
 *     puente de la transición mientras el POS no captura todas las ventas; va
 *     marcado y es el único camino donde el total NO lo pone el servidor.
 *
 * El botón «Timbrar» dispara la Edge Function `contadigital-facturar` con el
 * `modo` correspondiente; la API Key nunca toca el navegador. El pan va a TASA
 * 0% de IVA, así que subtotal = total.
 *
 * `fuente*`/`alTimbrar*` existen para el arnés de `mirar/facturacion.html`.
 */

const ZONA = 'America/Merida'
const hoyMerida = () => new Date().toLocaleDateString('en-CA', { timeZone: ZONA })
function diasAtras(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d.toLocaleDateString('en-CA', { timeZone: ZONA })
}
const inicioDeMes = () => `${hoyMerida().slice(0, 7)}-01`
const soloDigitos = (s: string) => s.replaceAll('-', '')

type SubModo = 'dia' | 'periodo' | 'manual'

/** Opciones comunes de los tres timbrados: prefactura, descripción y detalle. */
type OpcionesTimbrado = { soloGuardar?: boolean; comentario?: string; renglonUnico?: boolean; banco?: string }

/**
 * Descripciones preescritas para el concepto del CFDI (panadería). Salen en un
 * desplegable, pero la contadora también puede escribir la suya. Vacío = la
 * leyenda por omisión del servidor («Venta de pan y productos de panadería»).
 */
const LEYENDA_PANADERIA = 'Venta de pan y productos de panadería'

// Datos fiscales FIJOS del emisor y del receptor de la global. Son para la
// vista previa (aproximada); el CFDI real lo arma ContaDigital con su empresa.
const EMISOR_FISCAL = {
  nombre: 'KALALEV HOLDING',
  rfc: 'KHO2506056F0',
  regimen: '601 · General de Ley Personas Morales',
  domicilio: '29 A 183, Miguel Alemán, Mérida, Yucatán, C.P. 97148',
}
const RECEPTOR_FISCAL = {
  nombre: 'PUBLICO EN GENERAL',
  rfc: 'XAXX010101000',
  regimen: '616 · Sin obligaciones fiscales',
  uso: 'S01 · Sin efectos fiscales',
}
const PERIODICIDAD_TXT: Record<string, string> = {
  '01': 'Diaria', '02': 'Semanal', '03': 'Quincenal', '04': 'Mensual', '05': 'Bimestral',
}

const LEYENDAS_SUGERIDAS = [
  LEYENDA_PANADERIA,
  'Venta de pan, galletas y pastelitos',
  'Pan, galletas y pastelitos dulces',
  'Venta de productos de panadería al público en general',
]

/**
 * El concepto que irá al CFDI, igual que lo arma el servidor: por folio
 * «<descripción o leyenda> · Folio N»; en manual, el texto solo. Vacío = la
 * leyenda de panadería por omisión. Sirve para el preview de «cómo quedaría».
 */
function conceptoCFDI(descripcion: string, folio: number | null, desde: string, hasta: string): string {
  const base = descripcion.trim()
  if (folio == null) {
    return base || `${LEYENDA_PANADERIA} al público en general del ${desde} al ${hasta}`
  }
  return `${base || LEYENDA_PANADERIA} · Folio ${folio}`
}

/** El FolioOriginal con el que la Edge Function identifica cada global. */
function folioEsperado(sub: SubModo, fecha: string, desde: string, hasta: string, banco?: string): string {
  if (sub === 'dia') return `GLOBAL-${soloDigitos(fecha)}`
  if (sub === 'periodo') return `GLOBAL-${soloDigitos(desde)}-${soloDigitos(hasta)}${banco ? `-${banco.toUpperCase()}` : ''}`
  return `GLOBAL-MANUAL-${soloDigitos(desde)}-${soloDigitos(hasta)}`
}

/** Los bancos que se timbran por separado, en el orden de la casa. El efectivo
 *  es uno más: se ve y se timbra por periodo, folio por folio, como los demás. */
const BANCOS = [
  ['tarjeta', 'Terminal 1 · Banorte'],
  ['inbursa', 'Terminal 2 · Inbursa'],
  ['transferencia', 'Transferencia'],
  ['efectivo', 'Efectivo'],
] as const
type Banco = (typeof BANCOS)[number][0]

/** La forma de pago del SAT que el servidor pone en el CFDI según el banco. */
const FORMA_PAGO_BANCO: Record<Banco, string> = {
  tarjeta: '28 · Tarjeta de débito',
  inbursa: '28 · Tarjeta de débito',
  transferencia: '03 · Transferencia electrónica de fondos',
  efectivo: '01 · Efectivo',
}

function EstatusChip({ e }: { e: FacturaGlobal['estatus'] }) {
  if (e === 'timbrada') return <Chip tone="si">Timbrada</Chip>
  if (e === 'error') return <Chip tone="no">Error</Chip>
  if (e === 'cancelada') return <Chip tone="neutral">Cancelada</Chip>
  return <Chip tone="neutral">Prefactura (sin timbrar)</Chip>
}

/** Un dato con su etiqueta, para el panel de detalle. */
function Dato({ k, v }: { k: string; v: ReactNode }) {
  if (v == null || v === '') return null
  return (
    <div>
      <p className={cx.label}>{k}</p>
      <p className="text-sm text-sa-green-ink font-mono break-all">{v}</p>
    </div>
  )
}

/**
 * El detalle de una factura/prefactura: sus renglones (qué folios la componen,
 * con el concepto tal como va al CFDI) y los identificadores con que vive en
 * ContaDigital. Para no perderle la pista a nada.
 */
function DetallePanel({ d, cargando }: { d: DetalleFactura | null; cargando: boolean }) {
  if (cargando || !d) {
    return <p className={`text-sm ${cx.muted} py-2`}>{cargando ? 'Cargando detalle…' : 'Sin detalle.'}</p>
  }
  const esManual = d.tipo === 'manual'
  const base = d.periodo_desde ?? ''
  return (
    <div className="space-y-4 py-3">
      {/* La factura con su forma, para identificar de un vistazo que ya pasó. */}
      {d.renglones.length > 0 && (
        <VistaFactura
          renglones={d.renglones}
          total={d.total}
          esManual={esManual}
          periodicidadTxt={d.tipo === 'diaria' ? 'Diaria' : 'Mensual'}
          mes={base.split('-')[1] ?? ''}
          anio={base.split('-')[0] ?? ''}
          estatus={d.estatus_cd}
        />
      )}
      <div className="flex flex-wrap gap-x-8 gap-y-2">
        <Dato k="En ContaDigital" v={d.serie && d.folio_cfdi ? `Serie ${d.serie} · Folio ${d.folio_cfdi}` : null} />
        <Dato k="Estatus en ContaDigital" v={d.estatus_cd} />
        <Dato k="Id interno (ContaDigital)" v={d.id_contadigital} />
        <Dato k="Folio del sistema" v={d.folio_original} />
        <Dato k="UUID (al timbrar)" v={d.uuid} />
      </div>
      {(d.pdf_link || d.xml_link) && (
        <div className="flex gap-3">
          {d.pdf_link && <a className="text-sa-green underline" href={d.pdf_link} target="_blank" rel="noreferrer">Ver PDF</a>}
          {d.xml_link && <a className="text-sa-green underline" href={d.xml_link} target="_blank" rel="noreferrer">Ver XML</a>}
        </div>
      )}
      <div>
        <p className={`${cx.label} mb-1`}>Renglones ({d.renglones.length}) — así va cada folio en el CFDI</p>
        <div className={cx.tableWrap}>
          <table className={cx.table}>
            <thead className={cx.thead}>
              <tr>
                <th className={cx.th}>Concepto (como va en el CFDI)</th>
                <th className={cx.thNum}>Importe</th>
              </tr>
            </thead>
            <tbody className={cx.tbody}>
              {d.renglones.map((r, i) => (
                <tr key={i} className={cx.tr}>
                  <td className={cx.td}>{r.concepto}</td>
                  <td className={cx.tdNum}>{mxn(r.importe)}</td>
                </tr>
              ))}
              <tr className="bg-sa-cream-soft font-semibold">
                <td className={cx.td}>Total</td>
                <td className={cx.tdNum}>{mxn(d.total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/**
 * Vista previa con FORMA DE FACTURA (emisor, receptor, complemento global,
 * renglones y totales), para ver «cómo quedaría» antes de guardar/timbrar. Es
 * aproximada: el CFDI real lo arma y timbra ContaDigital.
 */
function VistaFactura({
  renglones, total, periodicidadTxt, mes, anio, esManual, estatus,
}: {
  renglones: { concepto: string; importe: number }[]
  total: number
  periodicidadTxt: string
  mes: string
  anio: string
  esManual: boolean
  /** Estatus en ContaDigital (PENDIENTE/TIMBRADA), para ver que ya pasó. Opcional. */
  estatus?: string | null
}) {
  const bloque = 'rounded-sa border border-sa-green-ink/10 bg-white p-3'
  const timbrada = (estatus ?? '').toUpperCase().includes('TIMBRAD')
  return (
    <div className="rounded-sa-lg border border-sa-green-ink/15 bg-white p-4 md:p-6 space-y-4 shadow-sa-sm">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="font-display text-xl text-sa-green-ink">Hojaldras Lily</p>
          <p className={`text-xs ${cx.muted}`}>
            {estatus ? (timbrada ? 'Así quedó la factura (timbrada)' : 'Así va la prefactura (sin timbrar)') : 'Vista previa — así se vería la factura'}
          </p>
        </div>
        <div className="text-right space-y-1">
          {estatus && (
            <Chip tone={timbrada ? 'si' : 'neutral'}>{timbrada ? 'Timbrada' : 'Prefactura'}</Chip>
          )}
          <p className="font-mono text-xs uppercase tracking-wide text-sa-green-ink/60">Factura global · Público en general</p>
          <p className="text-sm text-sa-green-ink">IVA tasa 0% · Uso {RECEPTOR_FISCAL.uso}</p>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        <div className={bloque}>
          <p className={cx.label}>Emisor</p>
          <p className="text-sm font-semibold text-sa-green-ink">{EMISOR_FISCAL.nombre}</p>
          <p className="font-mono text-xs text-sa-green-ink/80">{EMISOR_FISCAL.rfc}</p>
          <p className="text-xs text-sa-green-ink/70">{EMISOR_FISCAL.regimen}</p>
          <p className="text-xs text-sa-green-ink/70">{EMISOR_FISCAL.domicilio}</p>
        </div>
        <div className={bloque}>
          <p className={cx.label}>Receptor</p>
          <p className="text-sm font-semibold text-sa-green-ink">{RECEPTOR_FISCAL.nombre}</p>
          <p className="font-mono text-xs text-sa-green-ink/80">{RECEPTOR_FISCAL.rfc}</p>
          <p className="text-xs text-sa-green-ink/70">{RECEPTOR_FISCAL.regimen}</p>
          <p className="text-xs text-sa-green-ink/70">Uso CFDI: {RECEPTOR_FISCAL.uso}</p>
        </div>
      </div>

      {!esManual && (
        <div className={`${bloque} inline-block`}>
          <p className={cx.label}>Información global (complemento)</p>
          <p className="text-sm text-sa-green-ink">Periodicidad <b>{periodicidadTxt}</b> · Mes <b>{mes}</b> · Año <b>{anio}</b></p>
        </div>
      )}

      <div className={cx.tableWrap}>
        <table className={cx.table}>
          <thead className={cx.thead}>
            <tr>
              <th className={cx.th}>Cant.</th>
              <th className={cx.th}>Unidad</th>
              <th className={cx.th}>Clave SAT</th>
              <th className={cx.th}>Descripción</th>
              <th className={cx.th}>Impuesto</th>
              <th className={cx.thNum}>Importe</th>
            </tr>
          </thead>
          <tbody className={cx.tbody}>
            {renglones.map((r, i) => (
              <tr key={i} className={cx.tr}>
                <td className={cx.td}>1</td>
                <td className={cx.td}>H87 · Pieza</td>
                <td className={cx.td}>50181900</td>
                <td className={cx.td}>{r.concepto}</td>
                <td className={cx.td}>IVA 0%</td>
                <td className={cx.tdNum}>{mxn(r.importe)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex justify-end">
        <div className="w-full max-w-xs space-y-1">
          <div className="flex justify-between text-sm text-sa-green-ink"><span>Subtotal</span><span>{mxn(total)}</span></div>
          <div className="flex justify-between text-sm text-sa-green-ink"><span>IVA (0%)</span><span>{mxn(0)}</span></div>
          <div className="flex justify-between font-display text-lg text-sa-green-ink border-t border-sa-green-ink/10 pt-1"><span>Total</span><span>{mxn(total)}</span></div>
        </div>
      </div>
    </div>
  )
}

export default function Facturacion({
  fuenteVentas = (f: string) => ventasDelDia(sb, f),
  fuenteVentasPeriodo = (d: string, h: string, b?: string) => ventasDelPeriodo(sb, d, h, b),
  fuenteFacturas = (d: string, h: string) => facturasListar(sb, d, h),
  alTimbrar = (f: string, o?: OpcionesTimbrado) => timbrarGlobal(sb, f, o),
  alTimbrarPeriodo = (a: { desde: string; hasta: string; periodicidad?: PeriodicidadGlobal } & OpcionesTimbrado) => timbrarPeriodo(sb, a),
  alTimbrarManual = (a: { desde: string; hasta: string; total: number; periodicidad?: PeriodicidadGlobal } & OpcionesTimbrado) => timbrarManual(sb, a),
  alTimbrarPrefactura = (id: string) => timbrarPrefactura(sb, id),
  alCancelar = (a: { id: string; motivo?: string; folioSustitucion?: string; soloLiberar?: boolean }) => cancelarFacturaGlobal(sb, a),
  fuenteDetalle = (id: string) => detalleDeFactura(sb, id),
  fuenteCobertura = (d: string, h: string) => periodoCobertura(sb, d, h),
}: {
  fuenteVentas?: (fecha: string) => Promise<VentaDelDia[]>
  fuenteVentasPeriodo?: (desde: string, hasta: string, banco?: string) => Promise<VentaDelPeriodo[]>
  fuenteFacturas?: (desde: string, hasta: string) => Promise<FacturaGlobal[]>
  fuenteDetalle?: (id: string) => Promise<DetalleFactura>
  fuenteCobertura?: (desde: string, hasta: string) => Promise<CoberturaPeriodo | null>
  alTimbrar?: (fecha: string, o?: OpcionesTimbrado) => Promise<ResultadoTimbrado>
  alTimbrarPeriodo?: (a: { desde: string; hasta: string; periodicidad?: PeriodicidadGlobal } & OpcionesTimbrado) => Promise<ResultadoTimbrado>
  alTimbrarManual?: (a: { desde: string; hasta: string; total: number; periodicidad?: PeriodicidadGlobal } & OpcionesTimbrado) => Promise<ResultadoTimbrado>
  alTimbrarPrefactura?: (id: string) => Promise<ResultadoTimbrado>
  alCancelar?: (a: { id: string; motivo?: string; folioSustitucion?: string; soloLiberar?: boolean }) => Promise<ResultadoCancelacion>
} = {}) {
  // Global (a público en general), nominativa (a un cliente) o el desglose
  // informativo por método (para que contabilidad vea qué timbrar).
  const [modo, setModo] = useState<'global' | 'cliente' | 'desglose' | 'isyconta'>('global')
  const [sub, setSub] = useState<SubModo>('dia')

  const [fecha, setFecha] = useState(hoyMerida)
  const [desde, setDesde] = useState(inicioDeMes)
  const [hasta, setHasta] = useState(hoyMerida)
  const [periodicidad, setPeriodicidad] = useState<PeriodicidadGlobal>('04')
  const [montoManual, setMontoManual] = useState('')
  // Descripción opcional que la contadora puede mover. Vacía = leyenda de
  // panadería por omisión ('Venta de pan y productos de panadería', más el
  // folio en día/periodo). Con texto, se antepone al folio en el CFDI.
  const [descripcion, setDescripcion] = useState('')
  // Cómo va el detalle en el CFDI: un solo renglón con el total (recomendado,
  // lo común) o un renglón por folio.
  // La casa pidió el global SIEMPRE desglosado (un renglón por folio).
  const [renglonUnico, setRenglonUnico] = useState(false)
  // Qué banco se timbra en 'periodo' (uno por banco: Banorte/Inbursa/Transferencia).
  const [banco, setBanco] = useState<Banco>('tarjeta')

  const [ventas, setVentas] = useState<VentaDelDia[]>([])
  const [ventasPeriodo, setVentasPeriodo] = useState<VentaDelPeriodo[]>([])
  // De qué nota a qué nota abarca lo que se va a facturar: la casa lo pidió
  // para ver, al elegir las fechas, qué folios cubre el periodo.
  const [cobertura, setCobertura] = useState<CoberturaPeriodo | null>(null)
  const [facturas, setFacturas] = useState<FacturaGlobal[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [timbrando, setTimbrando] = useState(false)

  async function cargar() {
    setCargando(true); setError(null)
    try {
      const fac = fuenteFacturas(diasAtras(90), hoyMerida())
      // La cobertura (de qué nota a qué nota abarca) se pide para el rango que
      // se va a facturar: un día es (fecha, fecha); periodo y manual, (desde, hasta).
      const cob = sub === 'dia' ? fuenteCobertura(fecha, fecha) : fuenteCobertura(desde, hasta)
      if (sub === 'dia') {
        const [vs, fs, cb] = await Promise.all([fuenteVentas(fecha), fac, cob])
        setVentas(vs); setFacturas(fs); setCobertura(cb)
      } else if (sub === 'periodo') {
        const [vs, fs, cb] = await Promise.all([fuenteVentasPeriodo(desde, hasta, banco), fac, cob])
        setVentasPeriodo(vs); setFacturas(fs); setCobertura(cb)
      } else {
        const [fs, cb] = await Promise.all([fac, cob])
        setFacturas(fs); setCobertura(cb)
      }
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setCargando(false)
    }
  }
  useEffect(() => { void cargar() }, [sub, fecha, desde, hasta, banco]) // eslint-disable-line react-hooks/exhaustive-deps

  const totalDia = useMemo(() => ventas.reduce((s, v) => s + Number(v.total), 0), [ventas])
  const totalPeriodo = useMemo(() => ventasPeriodo.reduce((s, v) => s + Number(v.total), 0), [ventasPeriodo])
  const montoNum = Number(montoManual)

  const numFolios = sub === 'dia' ? ventas.length : sub === 'periodo' ? ventasPeriodo.length : null
  const totalMostrado = sub === 'dia' ? totalDia : sub === 'periodo' ? totalPeriodo : (montoNum || 0)
  const bancoLabel = BANCOS.find(([b]) => b === banco)?.[1] ?? ''

  const yaTimbrada = useMemo(() => {
    const fo = folioEsperado(sub, fecha, desde, hasta, sub === 'periodo' ? banco : undefined)
    return facturas.find((f) => f.folio_original === fo && f.estatus === 'timbrada') ?? null
  }, [facturas, sub, fecha, desde, hasta, banco])

  const puedeTimbrar =
    sub === 'manual' ? montoNum > 0 && !!desde && !!hasta && hasta >= desde
    : sub === 'periodo' ? ventasPeriodo.length > 0
    : ventas.length > 0

  async function timbrar(soloGuardar = false) {
    setTimbrando(true); setError(null); setOk(null); setAviso(null)
    try {
      const comentario = descripcion.trim() || undefined
      const o: OpcionesTimbrado = { soloGuardar, comentario, renglonUnico }
      let r: ResultadoTimbrado
      if (sub === 'dia') r = await alTimbrar(fecha, o)
      else if (sub === 'periodo') r = await alTimbrarPeriodo({ desde, hasta, periodicidad, banco, ...o })
      else r = await alTimbrarManual({ desde, hasta, total: montoNum, periodicidad, ...o })

      if (r.ok && r.factura) {
        setOk(r.yaExistia
          ? `Ese periodo ya estaba facturado (UUID ${r.factura.uuid ?? '—'}).`
          : r.prefactura
            ? `Prefactura guardada en ContaDigital (sin timbrar, no gasta timbre). Revísala o muévele lo que haga falta, y luego timbra.`
            : `Factura timbrada. UUID ${r.factura.uuid ?? '—'}.`)
        await cargar()
      } else {
        // Errores de negocio con mensaje claro (empresa no dada de alta, sin
        // ventas, faltan secretos…): se dice tal cual, no es falla del sistema.
        setAviso(r.error?.mensaje ?? 'ContaDigital no timbró la factura.')
      }
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setTimbrando(false)
    }
  }

  // Timbra una prefactura ya guardada (estatus 'pendiente'), por su id.
  async function timbrarPre(id: string) {
    setTimbrando(true); setError(null); setOk(null); setAviso(null)
    try {
      const r = await alTimbrarPrefactura(id)
      if (r.ok && r.factura && r.factura.estatus === 'timbrada') {
        setOk(`Prefactura timbrada. UUID ${r.factura.uuid ?? '—'}.`)
        await cargar()
      } else if (r.ok && r.factura) {
        setAviso('Se volvió a guardar, pero ContaDigital no la timbró. Revísala e intenta de nuevo.')
        await cargar()
      } else {
        setAviso(r.error?.mensaje ?? 'No se pudo timbrar la prefactura.')
      }
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setTimbrando(false)
    }
  }

  // Las prefacturas (guardadas sin timbrar) van en su propia lista, aparte de
  // las ya timbradas / con error.
  const prefacturas = useMemo(() => facturas.filter((f) => f.estatus === 'pendiente'), [facturas])
  const timbradas = useMemo(() => facturas.filter((f) => f.estatus !== 'pendiente'), [facturas])

  // Vista previa con forma de factura («cómo quedaría»), y los renglones tal
  // como irían al CFDI según el modo elegido.
  const [verVista, setVerVista] = useState(false)
  const renglonesPreview = useMemo(() => {
    if (sub === 'manual') {
      return montoNum > 0 ? [{ concepto: conceptoCFDI(descripcion, null, desde, hasta), importe: montoNum }] : []
    }
    const vs = sub === 'dia' ? ventas : ventasPeriodo
    if (renglonUnico) return [{ concepto: descripcion.trim() || LEYENDA_PANADERIA, importe: totalMostrado }]
    return vs.map((v) => ({ concepto: conceptoCFDI(descripcion, v.folio, desde, hasta), importe: Number(v.total) }))
  }, [sub, ventas, ventasPeriodo, renglonUnico, descripcion, desde, hasta, montoNum, totalMostrado])

  // Detalle expandible de una factura/prefactura (sus renglones + datos de
  // ContaDigital). Se carga al pedirlo y se muestra bajo su fila.
  const [detalleId, setDetalleId] = useState<string | null>(null)
  const [detalle, setDetalle] = useState<DetalleFactura | null>(null)
  const [cargandoDetalle, setCargandoDetalle] = useState(false)
  // Qué factura se está confirmando para cancelar, y con qué motivo del SAT.
  const [confirmarCancel, setConfirmarCancel] = useState<string | null>(null)
  const [motivoCancel, setMotivoCancel] = useState('02')
  const [sustitucionCancel, setSustitucionCancel] = useState('')

  // Cancela una factura: si está timbrada, el CFDI en ContaDigital (con su
  // motivo del SAT) y, si confirma, libera sus folios; `soloLiberar` salta
  // ContaDigital (ya se canceló en el portal) y solo libera.
  async function cancelar(id: string, opts: { motivo?: string; folioSustitucion?: string; soloLiberar?: boolean }) {
    setTimbrando(true); setError(null); setOk(null); setAviso(null)
    try {
      const r = await alCancelar({ id, ...opts })
      if (r.ok) {
        setConfirmarCancel(null)
        const n = r.folios_liberados ?? 0
        const folios = `${n} folio${n === 1 ? '' : 's'}`
        setOk(r.soloLocal
          ? `Se liberaron ${folios} en el sistema. El CFDI se cancela en ContaDigital ante el SAT.`
          : `Factura cancelada en ContaDigital y ${folios} liberados para rehacer la global.`)
        await cargar()
      } else {
        setAviso(r.error?.mensaje ?? 'ContaDigital no confirmó la cancelación; no se liberaron folios.')
      }
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setTimbrando(false)
    }
  }
  async function verDetalle(id: string) {
    if (detalleId === id) { setDetalleId(null); setDetalle(null); return }
    setDetalleId(id); setDetalle(null); setCargandoDetalle(true)
    try {
      setDetalle(await fuenteDetalle(id))
    } catch (e) {
      setError(mensajeDeError(e))
      setDetalleId(null)
    } finally {
      setCargandoDetalle(false)
    }
  }

  const periodoLabel = ([['04', 'Mensual'], ['03', 'Quincenal'], ['02', 'Semanal']] as const)

  // Desde el desglose informativo: «timbrar este importe» de un método (p. ej.
  // el efectivo del periodo) manda al «Monto manual» con el importe, las fechas
  // y una descripción que dice de qué método es, todo ya puesto. Reusa el
  // camino manual que ya existe —el único para declarar efectivo— sin tocar la
  // global de tarjeta.
  function timbrarComoManual(a: { desde: string; hasta: string; total: number; etiqueta: string }) {
    setModo('global')
    setSub('manual')
    setDesde(a.desde)
    setHasta(a.hasta)
    setMontoManual(a.total.toFixed(2))
    setDescripcion(`Ventas en ${a.etiqueta} del ${a.desde} al ${a.hasta}`)
    setOk(null); setAviso(null); setError(null)
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Facturación"
        subtitle="Factura global a público en general, o nominativa a un cliente (persona física o moral)."
      />

      <div className="flex flex-wrap gap-2">
        {([['global', 'Factura global'], ['cliente', 'Facturar a un cliente'], ['desglose', 'Desglose por método'], ['isyconta', 'Isyconta']] as const).map(([m, label]) => (
          <button
            key={m}
            onClick={() => setModo(m)}
            aria-pressed={modo === m}
            className={modo === m ? cx.btnPrimary : cx.btnSec}
          >
            {label}
          </button>
        ))}
      </div>

      {modo === 'isyconta' ? (
        <Isyconta embebido />
      ) : modo === 'desglose' ? (
        <FacturacionDesglose alTimbrarManual={timbrarComoManual} />
      ) : modo === 'cliente' ? <FacturacionCliente /> : (
      <>
      {/* Sub-switch: por día, por periodo o monto manual */}
      <div className="flex flex-wrap gap-2">
        {([['dia', 'Por día'], ['periodo', 'Por periodo'], ['manual', 'Monto manual']] as const).map(([m, label]) => (
          <button
            key={m}
            onClick={() => { setSub(m); setOk(null); setAviso(null); setError(null) }}
            aria-pressed={sub === m}
            className={`rounded-sa px-3 py-1.5 text-sm ${sub === m ? 'bg-sa-green text-sa-cream-paper' : 'bg-sa-cream-soft text-sa-green-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {sub === 'manual' ? (
        <div className="rounded-sa border border-sa-banana/50 bg-sa-banana/15 px-4 py-3 text-sm text-sa-green-ink">
          <b>Monto manual (transición).</b> Aquí el importe lo escribe la contadora; no sale de las ventas
          registradas. Úsalo mientras el sistema entra en operación. Queda marcado como «manual» en el historial.
        </div>
      ) : sub === 'periodo' ? (
        <p className={`text-xs ${cx.muted}`}>
          Se timbra <b>una global por banco</b>. Elige abajo el banco —Terminal 1, Terminal 2,
          Transferencia o <b>Efectivo</b>— y se timbra lo cobrado por ese método en el periodo, folio por folio.
          En un pago mixto, cada método cuenta solo su parte.
        </p>
      ) : (
        <p className={`text-xs ${cx.muted}`}>
          La factura global del día ampara <b>tarjeta, Inbursa y transferencia</b>. Para timbrar el <b>efectivo</b>,
          usa <b>Por periodo</b> y elige el banco «Efectivo».
        </p>
      )}

      {error && <ErrorMsg>{error}</ErrorMsg>}
      {ok && <OkMsg>{ok}</OkMsg>}
      {aviso && (
        <div className="rounded-sa border border-sa-banana/50 bg-sa-banana/15 px-4 py-3 text-sm text-sa-green-ink">
          {aviso}
        </div>
      )}

      <Panel>
        <div className="flex flex-wrap items-end gap-4">
          {sub === 'dia' ? (
            <>
              <Field label="Día a facturar">
                <input type="date" value={fecha} max={hoyMerida()} onChange={(e) => setFecha(e.target.value)} className={cx.input} />
              </Field>
              <div className="flex gap-2">
                <button className={cx.btnSec} onClick={() => setFecha(hoyMerida())}>Hoy</button>
                <button className={cx.btnSec} onClick={() => setFecha(diasAtras(1))}>Ayer</button>
              </div>
            </>
          ) : (
            <>
              <Field label="Desde">
                <input type="date" value={desde} max={hasta || hoyMerida()} onChange={(e) => setDesde(e.target.value)} className={cx.input} />
              </Field>
              <Field label="Hasta">
                <input type="date" value={hasta} max={hoyMerida()} onChange={(e) => setHasta(e.target.value)} className={cx.input} />
              </Field>
              <Field label="Periodicidad (SAT)">
                <select value={periodicidad} onChange={(e) => setPeriodicidad(e.target.value as PeriodicidadGlobal)} className={cx.input}>
                  {periodoLabel.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              {sub === 'manual' && (
                <Field label="Importe a facturar (MXN)">
                  <input
                    type="number" min="0" step="0.01" inputMode="decimal"
                    value={montoManual} onChange={(e) => setMontoManual(e.target.value)}
                    placeholder="0.00" className={cx.input}
                  />
                </Field>
              )}
            </>
          )}
        </div>

        {/* De qué nota a qué nota abarca lo que se va a timbrar. La casa lo
            pidió: al elegir las fechas, saber qué folios cubre el periodo.
            Cuenta TODAS las notas del rango (no solo las de tarjeta), para que
            la contadora vea el alcance completo del periodo. */}
        {cobertura && cobertura.primera_nota != null ? (
          <p className="mt-3 text-sm text-sa-green-ink">
            Abarca de la nota <b>#{cobertura.primera_nota}</b> a la <b>#{cobertura.ultima_nota}</b>
            {' '}· {cobertura.notas} nota{cobertura.notas === 1 ? '' : 's'} · {mxn(cobertura.total)} en total
            {(cobertura.ya_amparadas > 0 || cobertura.ya_nominadas > 0) && (
              <span className={`${cx.muted}`}>
                {' '}({cobertura.ya_amparadas > 0 && `${cobertura.ya_amparadas} ya en una global`}
                {cobertura.ya_amparadas > 0 && cobertura.ya_nominadas > 0 && ', '}
                {cobertura.ya_nominadas > 0 && `${cobertura.ya_nominadas} ya a un cliente`})
              </span>
            )}
          </p>
        ) : !cargando && (
          <p className={`mt-3 text-sm ${cx.muted}`}>No hay notas en ese periodo.</p>
        )}

        {/* Descripción editable: la contadora puede moverla. Vacía = 'Folio N'
            de siempre; con texto, se antepone al folio en el CFDI. */}
        <div className="mt-4">
          <Field label="Descripción (elige una o escribe la tuya)">
            {/* Combo: desplegable con sugerencias de panadería, pero también se
                puede teclear una descripción propia. Vacío = leyenda por
                omisión del servidor. */}
            <input
              type="text"
              list="leyendas-factura"
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder={sub === 'manual'
                ? 'Vacío = «Venta de pan y productos de panadería al público en general»'
                : renglonUnico
                  ? 'Vacío = «Venta de pan y productos de panadería»'
                  : 'Vacío = «Venta de pan y productos de panadería · Folio N»'}
              maxLength={900}
              className={cx.input}
              style={{ minWidth: '28rem' }}
            />
            <datalist id="leyendas-factura">
              {LEYENDAS_SUGERIDAS.map((l) => <option key={l} value={l} />)}
            </datalist>
          </Field>

          {/* Detalle del CFDI: un solo renglón (lo común) o uno por folio. En
              manual siempre es un solo renglón, así que no aplica. */}
          {sub !== 'manual' && (
            <div className="mt-3">
              <p className={cx.label}>Detalle en el CFDI</p>
              <div className="flex flex-wrap gap-2 mt-1">
                {([
                  [true, 'Un solo renglón', 'Un concepto y el total. Es lo común y más limpio.'],
                  [false, 'Un renglón por folio', 'Una línea por cada folio, con su concepto. Más detalle.'],
                ] as const).map(([v, label, ayuda]) => (
                  <button
                    key={String(v)}
                    type="button"
                    onClick={() => setRenglonUnico(v)}
                    aria-pressed={renglonUnico === v}
                    title={ayuda}
                    className={`rounded-sa px-3 py-1.5 text-sm ${renglonUnico === v ? 'bg-sa-green text-sa-cream-paper' : 'bg-sa-cream-soft text-sa-green-ink'}`}
                  >
                    {label}{v ? ' (recomendado)' : ''}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {sub === 'periodo' && (
          <div className="mt-5 space-y-4">
            {/* Un timbre por banco: la casa factura la global separada por
                terminal (Banorte / Inbursa) y por transferencia. El banco
                elegido manda el importe que se va a timbrar. */}
            <div>
              <p className={`${cx.label} mb-2`}>Banco a timbrar — uno por banco</p>
              <div className="flex flex-wrap gap-2">
                {BANCOS.map(([b, label]) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBanco(b)}
                    aria-pressed={banco === b}
                    className={`rounded-sa px-3 py-1.5 text-sm ${banco === b ? 'bg-sa-green text-sa-cream-paper' : 'bg-sa-cream-soft text-sa-green-ink'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className={`mt-2 text-sm ${cx.muted}`}>
                Vas a timbrar la global de <b className="text-sa-green-ink">{bancoLabel}</b>: <b className="text-sa-green-ink">{mxn(totalMostrado)}</b> en {numFolios ?? 0} folio{numFolios === 1 ? '' : 's'}.
                {' '}Forma de pago: <b className="text-sa-green-ink">{FORMA_PAGO_BANCO[banco]}</b>.
              </p>
            </div>
            <ResumenGlobalPeriodo desde={desde} hasta={hasta} bancoActivo={banco} onCambio={() => void cargar()} />
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-6">
          {numFolios !== null && (
            <div>
              <p className={cx.label}>{sub === 'periodo' ? `Folios de ${bancoLabel}` : 'Folios del periodo'}</p>
              <p className="font-display text-2xl text-sa-green-ink">{numFolios}</p>
            </div>
          )}
          <div>
            <p className={cx.label}>{sub === 'periodo' ? `Timbrado de ${bancoLabel}` : 'Total a facturar'}</p>
            <p className="font-display text-2xl text-sa-green-ink">{mxn(totalMostrado)}</p>
          </div>
          <div className="ml-auto">
            {yaTimbrada ? (
              <div className="text-right">
                <EstatusChip e="timbrada" />
                <p className={`mt-1 text-xs ${cx.muted}`}>Este periodo ya está facturado</p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {/* Prefactura: guarda en ContaDigital SIN timbrar (no gasta
                    timbre). Sirve para revisar/mover antes de la factura real. */}
                <button
                  className={cx.btnSec}
                  disabled={timbrando || !puedeTimbrar}
                  onClick={() => void timbrar(true)}
                  title="Guarda la prefactura en ContaDigital sin timbrar: no gasta timbre y se puede revisar o ajustar antes de la factura real"
                >
                  {timbrando ? 'Guardando…' : 'Guardar prefactura'}
                </button>
                <button
                  className={cx.btnPrimary}
                  disabled={timbrando || !puedeTimbrar}
                  onClick={() => void timbrar(false)}
                >
                  {timbrando ? 'Timbrando…' : sub === 'manual' ? 'Timbrar monto manual' : sub === 'periodo' ? `Timbrar global de ${bancoLabel}` : 'Timbrar factura global'}
                </button>
              </div>
            )}
          </div>
        </div>
      </Panel>

      {/* Vista «cómo quedaría» con forma de factura. */}
      {renglonesPreview.length > 0 && (
        <div>
          <button
            className={cx.btnSec}
            onClick={() => setVerVista((v) => !v)}
            aria-pressed={verVista}
          >
            {verVista ? 'Ocultar vista de factura' : 'Ver cómo quedaría (vista de factura)'}
          </button>
          {verVista && (
            <div className="mt-3">
              <VistaFactura
                renglones={renglonesPreview}
                total={totalMostrado}
                esManual={sub === 'manual'}
                periodicidadTxt={sub === 'dia' ? 'Diaria' : (PERIODICIDAD_TXT[periodicidad] ?? 'Mensual')}
                mes={(sub === 'dia' ? fecha : desde).split('-')[1] ?? ''}
                anio={(sub === 'dia' ? fecha : desde).split('-')[0] ?? ''}
              />
            </div>
          )}
        </div>
      )}

      {/* Preview: cómo quedaría la prefactura (día o periodo; en manual es un
          solo renglón, abajo). Un renglón por folio, con el concepto que irá
          al CFDI — así se ve antes de guardar/timbrar y no hay pierde. */}
      {sub !== 'manual' && (
        <div>
          <p className={`${cx.h3} mb-1`}>
            Así quedaría la {sub === 'dia' ? `factura del ${fecha}` : `factura del ${desde} al ${hasta}`}
          </p>
          <p className={`text-xs ${cx.muted} mb-2`}>
            {renglonUnico
              ? <>En el CFDI va <b>un solo renglón</b> con el total; abajo, los folios que ampara. Cambia la <b>Descripción</b> o el <b>Detalle</b> de arriba y aquí se actualiza.</>
              : <>Un renglón por folio, con el concepto tal como irá al CFDI. Cambia la <b>Descripción</b> o el <b>Detalle</b> de arriba y aquí se actualiza.</>}
          </p>
          {cargando ? (
            <Loading>Cargando…</Loading>
          ) : (sub === 'dia' ? ventas.length === 0 : ventasPeriodo.length === 0) ? (
            <Panel><p className={`text-sm ${cx.muted}`}>No hay ventas por facturar en ese periodo.</p></Panel>
          ) : renglonUnico ? (
            <div className="space-y-3">
              {/* El único renglón, tal como va en el CFDI. */}
              <div className={cx.tableWrap}>
                <table className={cx.table}>
                  <thead className={cx.thead}>
                    <tr>
                      <th className={cx.th}>Concepto (como irá en el CFDI)</th>
                      <th className={cx.thNum}>Importe</th>
                    </tr>
                  </thead>
                  <tbody className={cx.tbody}>
                    <tr className={cx.tr}>
                      <td className={cx.td}>{descripcion.trim() || LEYENDA_PANADERIA}</td>
                      <td className={cx.tdNum}>{mxn(totalMostrado)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {/* Los folios que ampara (cobrados con tarjeta). */}
              <details>
                <summary className={`${cx.label} cursor-pointer`}>
                  Ampara {sub === 'dia' ? ventas.length : ventasPeriodo.length} folios cobrados con {sub === 'periodo' ? bancoLabel : 'tarjeta'} (ver)
                </summary>
                <div className={`${cx.tableWrap} mt-2`}>
                  <table className={cx.table}>
                    <thead className={cx.thead}>
                      <tr>
                        <th className={cx.th}>Folio</th>
                        {sub === 'periodo' && <th className={cx.th}>Día</th>}
                        <th className={cx.th}>Canal</th>
                        <th className={cx.thNum}>Importe</th>
                      </tr>
                    </thead>
                    <tbody className={cx.tbody}>
                      {(sub === 'dia' ? ventas : ventasPeriodo).map((v) => (
                        <tr key={v.folio} className={cx.tr}>
                          <td className={cx.td}>Folio {v.folio}</td>
                          {sub === 'periodo' && <td className={cx.td}>{(v as VentaDelPeriodo).fecha}</td>}
                          <td className={cx.td}>{v.canal}</td>
                          <td className={cx.tdNum}>{mxn(v.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          ) : (
            <div className={cx.tableWrap}>
              <table className={cx.table}>
                <thead className={cx.thead}>
                  <tr>
                    <th className={cx.th}>Folio</th>
                    {sub === 'periodo' && <th className={cx.th}>Día</th>}
                    <th className={cx.th}>Canal</th>
                    <th className={cx.th}>Concepto (como irá en el CFDI)</th>
                    <th className={cx.thNum}>Importe</th>
                  </tr>
                </thead>
                <tbody className={cx.tbody}>
                  {(sub === 'dia' ? ventas : ventasPeriodo).map((v) => (
                    <tr key={v.folio} className={cx.tr}>
                      <td className={cx.td}>Folio {v.folio}</td>
                      {sub === 'periodo' && <td className={cx.td}>{(v as VentaDelPeriodo).fecha}</td>}
                      <td className={cx.td}>{v.canal}</td>
                      <td className={cx.td}>{conceptoCFDI(descripcion, v.folio, desde, hasta)}</td>
                      <td className={cx.tdNum}>{mxn(v.total)}</td>
                    </tr>
                  ))}
                  <tr className="bg-sa-cream-soft font-semibold">
                    <td className={cx.td} colSpan={sub === 'periodo' ? 4 : 3}>Total de la factura</td>
                    <td className={cx.tdNum}>{mxn(totalMostrado)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Preview del monto manual: un solo renglón, su concepto tal cual irá. */}
      {sub === 'manual' && montoNum > 0 && (
        <div>
          <p className={`${cx.h3} mb-1`}>Así quedaría la factura</p>
          <p className={`text-xs ${cx.muted} mb-2`}>Un solo renglón con el importe que tecleaste.</p>
          <div className={cx.tableWrap}>
            <table className={cx.table}>
              <thead className={cx.thead}>
                <tr>
                  <th className={cx.th}>Concepto (como irá en el CFDI)</th>
                  <th className={cx.thNum}>Importe</th>
                </tr>
              </thead>
              <tbody className={cx.tbody}>
                <tr className={cx.tr}>
                  <td className={cx.td}>{conceptoCFDI(descripcion, null, desde, hasta)}</td>
                  <td className={cx.tdNum}>{mxn(montoNum)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Prefacturas: guardadas sin timbrar. Se revisan y se timbran de aquí. */}
      {prefacturas.length > 0 && (
        <div>
          <p className={`${cx.h3} mb-2`}>Prefacturas (sin timbrar)</p>
          <p className={`text-xs ${cx.muted} mb-2`}>
            Guardadas en ContaDigital para revisar antes de timbrar. Mira el PDF y, cuando esté bien,
            dale <b>Timbrar</b>: se convierte en la factura real (consume un timbre).
          </p>
          <div className={cx.tableWrap}>
            <table className={cx.table}>
              <thead className={cx.thead}>
                <tr>
                  <th className={cx.th}>Periodo</th>
                  <th className={cx.th}>Descripción</th>
                  <th className={cx.th}>Folios</th>
                  <th className={cx.thNum}>Total</th>
                  <th className={cx.th}>En ContaDigital</th>
                  <th className={cx.th} />
                </tr>
              </thead>
              <tbody className={cx.tbody}>
                {prefacturas.map((f) => (
                  <Fragment key={f.id}>
                    <tr className={cx.tr}>
                      <td className={cx.td}>
                        {!f.periodo_hasta || f.periodo_desde === f.periodo_hasta
                          ? (f.periodo_desde ?? f.fecha)
                          : `${f.periodo_desde} a ${f.periodo_hasta}`}
                      </td>
                      <td className={cx.td}>{f.comentario ?? <span className={cx.muted}>Panadería (por omisión)</span>}</td>
                      <td className={cx.td}>{f.num_folios}</td>
                      <td className={cx.tdNum}>{mxn(f.total)}</td>
                      <td className={`${cx.td} font-mono text-xs`}>
                        {f.serie && f.folio_cfdi ? `Serie ${f.serie} · Folio ${f.folio_cfdi}` : <span className={cx.muted}>—</span>}
                      </td>
                      <td className={cx.td}>
                        <div className="flex flex-wrap gap-2 justify-end">
                          <button className={cx.btnSec} onClick={() => void verDetalle(f.id)}>
                            {detalleId === f.id ? 'Ocultar' : 'Ver detalle'}
                          </button>
                          <button className={cx.btnPrimary} disabled={timbrando} onClick={() => void timbrarPre(f.id)}>
                            {timbrando ? 'Timbrando…' : 'Timbrar'}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {detalleId === f.id && (
                      <tr>
                        <td className="p-0" colSpan={6}>
                          <div className="px-4 bg-sa-cream-soft/40">
                            <DetallePanel d={detalle} cargando={cargandoDetalle} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div>
        <p className={`${cx.h3} mb-2`}>Facturas timbradas</p>
        {timbradas.length === 0 ? (
          <Panel><p className={`text-sm ${cx.muted}`}>Todavía no hay facturas.</p></Panel>
        ) : (
          <div className={cx.tableWrap}>
            <table className={cx.table}>
              <thead className={cx.thead}>
                <tr>
                  <th className={cx.th}>Día</th>
                  <th className={cx.th}>Estatus</th>
                  <th className={cx.th}>Folios</th>
                  <th className={cx.thNum}>Total</th>
                  <th className={cx.th}>UUID</th>
                  <th className={cx.th}>Comprobante</th>
                  <th className={cx.th} />
                </tr>
              </thead>
              <tbody className={cx.tbody}>
                {timbradas.map((f) => (
                  <Fragment key={f.id}>
                    <tr className={cx.tr}>
                      <td className={cx.td}>{f.fecha}</td>
                      <td className={cx.td}><EstatusChip e={f.estatus} /></td>
                      <td className={cx.td}>{f.num_folios}</td>
                      <td className={cx.tdNum}>{mxn(f.total)}</td>
                      <td className={`${cx.td} font-mono text-xs`}>{f.uuid ?? (f.mensaje ? `— ${f.mensaje}` : '—')}</td>
                      <td className={cx.td}>
                        <div className="flex gap-3">
                          {f.pdf_link && <a className="text-sa-green underline" href={f.pdf_link} target="_blank" rel="noreferrer">PDF</a>}
                          {f.xml_link && <a className="text-sa-green underline" href={f.xml_link} target="_blank" rel="noreferrer">XML</a>}
                          {!f.pdf_link && !f.xml_link && <span className={cx.muted}>—</span>}
                        </div>
                      </td>
                      <td className={cx.td}>
                        <div className="flex flex-wrap gap-2 justify-end">
                          <button className={cx.btnSec} onClick={() => void verDetalle(f.id)}>
                            {detalleId === f.id ? 'Ocultar' : 'Ver detalle'}
                          </button>
                          {f.estatus !== 'cancelada' && (
                            <button
                              className="rounded-sa px-3 py-1.5 text-sm border border-sa-green-deep/40 text-sa-green-deep hover:bg-sa-green-deep/5"
                              onClick={() => { setConfirmarCancel(f.id); setDetalleId(null); setMotivoCancel('02'); setSustitucionCancel('') }}
                            >
                              Cancelar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {detalleId === f.id && (
                      <tr>
                        <td className="p-0" colSpan={7}>
                          <div className="px-4 bg-sa-cream-soft/40">
                            <DetallePanel d={detalle} cargando={cargandoDetalle} />
                          </div>
                        </td>
                      </tr>
                    )}
                    {confirmarCancel === f.id && (
                      <tr>
                        <td className="p-0" colSpan={7}>
                          <div className="px-4 py-3 bg-sa-green-deep/5 border-l-4 border-sa-green-deep space-y-3">
                            <p className="text-sm font-semibold text-sa-green-ink">
                              ¿Cancelar esta factura y devolver sus folios?
                            </p>
                            {f.uuid ? (
                              <>
                                <p className="text-xs text-sa-green-ink/70">
                                  Se <b>cancela el CFDI en ContaDigital</b> (ante el SAT, UUID {f.uuid}) y, <b>solo si confirma</b>,
                                  se liberan sus folios para rehacer la global. Elige el motivo del SAT:
                                </p>
                                <div className="flex flex-wrap items-end gap-3">
                                  <Field label="Motivo de la cancelación (SAT)">
                                    <select value={motivoCancel} onChange={(e) => setMotivoCancel(e.target.value)} className={cx.input}>
                                      <option value="02">02 · Comprobante con errores sin relación</option>
                                      <option value="03">03 · No se llevó a cabo la operación</option>
                                      <option value="04">04 · Operación nominativa de una global</option>
                                      <option value="01">01 · Con errores, con relación (lo sustituye otra)</option>
                                    </select>
                                  </Field>
                                  {motivoCancel === '01' && (
                                    <Field label="UUID de la factura que la sustituye">
                                      <input
                                        type="text" value={sustitucionCancel}
                                        onChange={(e) => setSustitucionCancel(e.target.value)}
                                        placeholder="UUID del CFDI nuevo" className={cx.input} style={{ minWidth: '22rem' }}
                                      />
                                    </Field>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    className={cx.btnPrimary}
                                    disabled={timbrando || (motivoCancel === '01' && !sustitucionCancel.trim())}
                                    onClick={() => void cancelar(f.id, { motivo: motivoCancel, folioSustitucion: sustitucionCancel.trim() || undefined })}
                                  >
                                    {timbrando ? 'Cancelando…' : 'Cancelar en ContaDigital y devolver folios'}
                                  </button>
                                  <button className={cx.btnSec} disabled={timbrando} onClick={() => setConfirmarCancel(null)}>
                                    No
                                  </button>
                                  <button
                                    className={`text-xs ${cx.muted} underline ml-1`}
                                    disabled={timbrando}
                                    title="Úsalo solo si YA cancelaste esta factura en el portal de ContaDigital. No la cancela ante el SAT; solo suelta los folios."
                                    onClick={() => void cancelar(f.id, { soloLiberar: true })}
                                  >
                                    Solo liberar folios (ya la cancelé en ContaDigital)
                                  </button>
                                </div>
                              </>
                            ) : (
                              <>
                                <p className="text-xs text-sa-green-ink/70">
                                  No está timbrada (es {f.estatus === 'pendiente' ? 'una prefactura' : 'un intento con error'}): no hay CFDI que
                                  cancelar en el SAT. Solo se marca <b>cancelada</b> y se liberan sus folios.
                                </p>
                                <div className="flex flex-wrap gap-2">
                                  <button className={cx.btnPrimary} disabled={timbrando} onClick={() => void cancelar(f.id, { soloLiberar: true })}>
                                    {timbrando ? 'Liberando…' : 'Sí, liberar folios'}
                                  </button>
                                  <button className={cx.btnSec} disabled={timbrando} onClick={() => setConfirmarCancel(null)}>
                                    No
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ProductoFiscalTasaCero />
      </>
      )}
    </div>
  )
}
