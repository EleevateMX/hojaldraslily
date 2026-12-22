import type { ClienteLily } from '../client'

// Facturación global diaria con ContaDigital. El timbrado vive en la Edge
// Function `contadigital-facturar` (ahí están los secretos); aquí solo se lee
// qué se factura y se dispara la función.

type RpcFn = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>

async function rpc<T>(sb: ClienteLily, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (sb.rpc as unknown as RpcFn)(fn, args)
  if (error) throw error
  return data as T
}

/** Una venta del día, como va a salir en la factura: folio = total. */
export interface VentaDelDia {
  folio: number
  total: number
  hora: string
  canal: string
}

/** Una factura global ya guardada (timbrada o con error). */
export interface FacturaGlobal {
  id: string
  fecha: string
  folio_original: string
  ambiente: string
  id_empresa: number | null
  uuid: string | null
  serie: string | null
  folio_cfdi: number | null
  estatus: 'pendiente' | 'timbrada' | 'error' | 'cancelada'
  num_folios: number
  subtotal: number
  iva: number
  total: number
  pdf_link: string | null
  xml_link: string | null
  mensaje: string | null
  created_at: string
  // Para re-timbrar una prefactura y para mostrarla con su periodo/descripción.
  tipo?: 'diaria' | 'periodo' | 'manual'
  periodo_desde?: string | null
  periodo_hasta?: string | null
  comentario?: string | null
  /** true = el CFDI lleva un solo renglón con el total; false = uno por folio. */
  renglon_unico?: boolean
}

/** Qué se factura ese día: las ventas pagadas, una por folio. */
export async function ventasDelDia(sb: ClienteLily, fecha: string): Promise<VentaDelDia[]> {
  return (await rpc<VentaDelDia[] | null>(sb, 'fn_facturacion_dia', { p_fecha: fecha })) ?? []
}

/** Una venta de un periodo: como la del día, pero trae su fecha. */
export interface VentaDelPeriodo extends VentaDelDia {
  fecha: string
}

/**
 * Qué se factura en un rango de fechas: las ventas pagadas, una por folio.
 * Con `banco` ('tarjeta'|'inbursa'|'transferencia'|'efectivo') trae solo la
 * parte de ese banco, para timbrar la global por banco.
 */
export async function ventasDelPeriodo(
  sb: ClienteLily,
  desde: string,
  hasta: string,
  banco?: string,
): Promise<VentaDelPeriodo[]> {
  return (await rpc<VentaDelPeriodo[] | null>(
    sb,
    banco ? 'fn_facturacion_periodo_banco' : 'fn_facturacion_periodo',
    banco ? { p_desde: desde, p_hasta: hasta, p_banco: banco } : { p_desde: desde, p_hasta: hasta },
  )) ?? []
}

/** El historial de facturas globales en un rango de fechas. */
export async function facturasListar(sb: ClienteLily, desde: string, hasta: string): Promise<FacturaGlobal[]> {
  return (await rpc<FacturaGlobal[] | null>(sb, 'fn_facturas_listar', { p_desde: desde, p_hasta: hasta })) ?? []
}

// --------- Desglose por método (informativo, para contabilidad) ------------
// La contadora quiere ver, de un periodo, cuánto entró por cada forma de pago
// para saber qué timbrar al SAT. Es de solo lectura (no timbra). La global por
// periodo ya se timbra por banco, EFECTIVO incluido (folio por folio); este
// desglose sirve para verlo todo junto y para el monto manual multi-método.

/** Lo que entró por un método en el periodo, con el rango de folios de ese método. */
export interface DesgloseMetodo {
  /** `efectivo` | `tarjeta` | `inbursa` | `transferencia` | `rappi` | … */
  metodo: string
  /** Cuántas notas (folios) tuvieron algo de ese método. */
  notas: number
  /** Importe cobrado por ese método (las partes de un pago mixto cuentan por separado). */
  importe: number
  primera_nota: number | null
  ultima_nota: number | null
}

/** El desglose de ventas por método de pago en un rango de fechas (informativo). */
export async function desgloseVentasPeriodo(sb: ClienteLily, desde: string, hasta: string): Promise<DesgloseMetodo[]> {
  return (await rpc<DesgloseMetodo[] | null>(sb, 'fn_ventas_desglose_periodo', { p_desde: desde, p_hasta: hasta })) ?? []
}

// --------- Buscar un folio: su total y con qué se pagó --------------------
// La contadora teclea un folio y quiere su total y su(s) método(s) de pago.
// Un pago MIXTO sale como VARIAS partes (una por método). Solo lectura.

/** Una parte de pago de un folio: con qué se pagó y cuánto. */
export interface PartePagoFolio {
  /** `efectivo` | `tarjeta` | `inbursa` | `transferencia` | `rappi` | … */
  metodo: string
  importe: number
}

/** Un folio con su total y con qué se pagó (una o varias partes). */
export interface FolioConPago {
  folio: number
  fecha: string
  hora: string
  canal: string
  total: number
  estado: string
  cancelada: boolean
  /** Las partes de pago aprobadas. Vacío = folio sin pago vigente (sin cobrar o cancelado). */
  partes: PartePagoFolio[]
}

interface RenglonFolioPago {
  folio: number
  fecha: string
  hora: string
  canal: string
  total: number | string
  estado: string
  cancelada: boolean
  metodo: string | null
  importe: number | string | null
}

/** Busca un folio y devuelve su total y con qué se pagó, o null si no existe. */
export async function folioConPago(sb: ClienteLily, folio: number): Promise<FolioConPago | null> {
  const filas = (await rpc<RenglonFolioPago[] | null>(sb, 'fn_folio_con_pago', { p_folio: folio })) ?? []
  if (filas.length === 0) return null
  const r = filas[0]
  return {
    folio: r.folio,
    fecha: r.fecha,
    hora: r.hora,
    canal: r.canal,
    total: Number(r.total),
    estado: r.estado,
    cancelada: r.cancelada,
    partes: filas
      .filter((f) => f.metodo != null)
      .map((f) => ({ metodo: f.metodo as string, importe: Number(f.importe) })),
  }
}

/** Qué notas abarca un periodo: de cuál a cuál, cuántas, su total y cuántas ya se facturaron. */
export interface CoberturaPeriodo {
  primera_nota: number | null
  ultima_nota: number | null
  notas: number
  total: number
  ya_amparadas: number
  ya_nominadas: number
}

/** La cobertura de un periodo (de qué nota a qué nota abarca), para el timbrado. */
export async function periodoCobertura(sb: ClienteLily, desde: string, hasta: string): Promise<CoberturaPeriodo | null> {
  const filas = await rpc<CoberturaPeriodo[] | null>(sb, 'fn_periodo_cobertura', { p_desde: desde, p_hasta: hasta })
  const c = filas && filas[0]
  // La función siempre devuelve una fila; si el periodo está vacío, viene con
  // folios en null. Eso se trata como «sin notas», no como un error.
  return c && c.primera_nota != null ? c : (c ?? null)
}

/** Un renglón de una factura/prefactura: su concepto (con el folio) y su importe. */
export interface RenglonFactura {
  concepto: string
  importe: number
}

/**
 * El detalle completo de una factura/prefactura para verla sin pierde: sus
 * renglones (qué folios la componen) y los identificadores con que vive en
 * ContaDigital (Id interno, serie/folio, estatus, UUID, FolioOriginal).
 */
export interface DetalleFactura {
  id_contadigital: string | null
  serie: string | null
  folio_cfdi: number | null
  estatus_cd: string | null
  uuid: string | null
  folio_original: string | null
  tipo: 'diaria' | 'periodo' | 'manual' | null
  periodo_desde: string | null
  periodo_hasta: string | null
  total: number
  num_folios: number
  comentario: string | null
  pdf_link: string | null
  xml_link: string | null
  mensaje: string | null
  renglones: RenglonFactura[]
}

/** El detalle de una factura/prefactura por su id (renglones + datos de ContaDigital). */
export async function detalleDeFactura(sb: ClienteLily, id: string): Promise<DetalleFactura> {
  return await rpc<DetalleFactura>(sb, 'fn_factura_detalle', { p_id: id })
}

/** Resultado de cancelar una global (en ContaDigital y/o liberar sus folios). */
export interface ResultadoCancelacion {
  ok: boolean
  folios_liberados?: number
  /** true = solo se liberó en el sistema (no se tocó ContaDigital). */
  soloLocal?: boolean
  yaCancelada?: boolean
  cancelacion?: unknown
  error?: { codigo: string; mensaje: string }
}

/**
 * Cancela una factura global. Si está timbrada, **cancela el CFDI en
 * ContaDigital** (ante el SAT) con el `motivo` del SAT (01 sustitución —exige
 * `folioSustitucion`—, 02, 03, 04) y SOLO si ContaDigital confirma libera sus
 * folios para rehacer la global. `soloLiberar` salta ContaDigital (ya se canceló
 * en el portal): solo libera las notas. Sin timbrar, solo libera. El timbrado y
 * la liberación viven en la Edge Function `contadigital-cancelar`.
 */
export async function cancelarFacturaGlobal(
  sb: ClienteLily,
  a: { id: string; motivo?: string; folioSustitucion?: string; soloLiberar?: boolean },
): Promise<ResultadoCancelacion> {
  return invocarFn<ResultadoCancelacion>(sb, 'contadigital-cancelar', {
    factura_id: a.id,
    motivo: a.motivo,
    folio_sustitucion: a.folioSustitucion,
    solo_liberar: a.soloLiberar,
  })
}

export interface ResultadoTimbrado {
  ok: boolean
  yaExistia?: boolean
  /** true cuando se guardó una PREFACTURA (SoloGuardar): queda sin timbrar. */
  prefactura?: boolean
  factura?: FacturaGlobal
  error?: { codigo: string; mensaje: string }
  faltan?: string[]
  empresas_disponibles?: { RFC: string; Nombre: string; Creditos: number }[]
}

/**
 * Timbra la factura global del día. Devuelve el resultado tal cual lo da la
 * Edge Function: `ok` con la factura, o `error` con el código y el mensaje
 * (por ejemplo `empresa_no_alta` mientras el RFC no esté en ContaDigital).
 */
export async function timbrarGlobal(
  sb: ClienteLily,
  fecha: string,
  opts: { ambiente?: 'pro' | 'pruebas'; soloGuardar?: boolean; comentario?: string; renglonUnico?: boolean } = {},
): Promise<ResultadoTimbrado> {
  return invocarFn<ResultadoTimbrado>(sb, 'contadigital-facturar', {
    modo: 'dia', fecha, ambiente: opts.ambiente, solo_guardar: opts.soloGuardar,
    comentario: opts.comentario, renglon_unico: opts.renglonUnico,
  })
}

/**
 * Timbra una PREFACTURA ya guardada (estatus 'pendiente'), por su id. El
 * servidor la reconstruye desde su propia fila —mismo periodo, total,
 * periodicidad y descripción— y la timbra EN SU LUGAR. Si falla, la prefactura
 * se queda pendiente para reintentar.
 */
export async function timbrarPrefactura(sb: ClienteLily, id: string): Promise<ResultadoTimbrado> {
  return invocarFn<ResultadoTimbrado>(sb, 'contadigital-facturar', { prefactura_id: id })
}

/** La periodicidad del complemento global del SAT. */
export type PeriodicidadGlobal = '02' | '03' | '04' // semanal | quincenal | mensual

/**
 * Timbra una global por PERIODO: suma los folios reales del rango (el total lo
 * sigue poniendo el servidor, un renglón por folio).
 */
export async function timbrarPeriodo(
  sb: ClienteLily,
  args: { desde: string; hasta: string; periodicidad?: PeriodicidadGlobal; ambiente?: 'pro' | 'pruebas'; soloGuardar?: boolean; comentario?: string; renglonUnico?: boolean; banco?: string },
): Promise<ResultadoTimbrado> {
  return invocarFn<ResultadoTimbrado>(sb, 'contadigital-facturar', {
    modo: 'periodo', desde: args.desde, hasta: args.hasta,
    periodicidad: args.periodicidad, ambiente: args.ambiente, solo_guardar: args.soloGuardar,
    comentario: args.comentario, renglon_unico: args.renglonUnico, banco: args.banco,
  })
}

/**
 * Timbra una global por MONTO MANUAL (transición): un solo renglón con el
 * importe que teclea la contadora para un periodo. Es el único camino donde el
 * total no sale de las ventas registradas.
 */
export async function timbrarManual(
  sb: ClienteLily,
  args: { desde: string; hasta: string; total: number; periodicidad?: PeriodicidadGlobal; ambiente?: 'pro' | 'pruebas'; soloGuardar?: boolean; comentario?: string; renglonUnico?: boolean },
): Promise<ResultadoTimbrado> {
  return invocarFn<ResultadoTimbrado>(sb, 'contadigital-facturar', {
    modo: 'manual', desde: args.desde, hasta: args.hasta, total: args.total,
    periodicidad: args.periodicidad, ambiente: args.ambiente, solo_guardar: args.soloGuardar,
    comentario: args.comentario,
  })
}

/**
 * Invoca una Edge Function y desenvuelve su respuesta.
 *
 * Las funciones de ContaDigital contestan JSON con `ok:false` en los errores de
 * negocio (empresa no dada de alta, sin ventas, folio ya facturado…), pero
 * supabase-js los marca como error HTTP. Se rescata el cuerpo para enseñar el
 * mensaje de verdad en vez de un «falló la red».
 */
async function invocarFn<T>(sb: ClienteLily, fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.functions.invoke(fn, { body })
  if (error) {
    const cuerpo = (error as { context?: { body?: unknown } }).context?.body
    if (cuerpo) {
      try { return (typeof cuerpo === 'string' ? JSON.parse(cuerpo) : cuerpo) as T } catch { /* cae abajo */ }
    }
    return { ok: false, error: { codigo: 'red', mensaje: (error as Error).message } } as unknown as T
  }
  return data as T
}

// ---------------- Producto fiscal (Tasa 0% en ContaDigital) ----------------
// Dejar el producto genérico de pan (CONTADIGITAL_ID_PRODUCTO) en IVA Tasa 0%,
// no «Exento». Vive en la Edge Function `contadigital-producto`.

/** Respuesta de leer/corregir el producto genérico de pan en ContaDigital. */
export interface ProductoFiscal {
  ok: boolean
  accion?: string
  id?: number | null
  mismoId?: boolean
  antes?: Record<string, unknown>
  fiscal?: Record<string, unknown>
  producto?: Record<string, unknown>
  aviso?: string
  error?: { codigo: string; mensaje: string }
}

/** Lee el producto de pan en ContaDigital (diagnóstico; no cambia nada). */
export async function revisarProductoFiscal(sb: ClienteLily): Promise<ProductoFiscal> {
  return invocarFn<ProductoFiscal>(sb, 'contadigital-producto', { accion: 'leer' })
}

/** Deja el producto de pan en IVA Tasa 0% (no exento) en ContaDigital. */
export async function ponerProductoTasaCero(sb: ClienteLily): Promise<ProductoFiscal> {
  return invocarFn<ProductoFiscal>(sb, 'contadigital-producto', { accion: 'tasa_cero' })
}

// -------------------- Isyconta: tablero de ContaDigital ---------------------
// Estado de la cuenta de KALALEV HOLDING en ContaDigital, de solo lectura, con
// los secretos del proyecto. Vive en la Edge Function `contadigital-cuenta`.

/** El emisor y sus timbres, tal como los da ContaDigital. */
export interface EmisorContaDigital {
  id: number
  rfc: string
  nombre: string
  cp: string | null
  creditos: number | null
}

/** Un cliente de ContaDigital, resumido para el tablero. */
export interface ClienteResumen {
  id: number
  rfc: string
  razonSocial: string
  regimenFiscal: string | null
  usoCFDI: string | null
  cp: string | null
}

/** El producto fiscal genérico de pan y su trato de impuesto. */
export interface ProductoResumen {
  id: number | null
  claveSat: string | null
  descripcion: string | null
  fiscal: Record<string, unknown>
  tasaCero: boolean
}

/** El estado completo de la cuenta de ContaDigital. */
export interface EstadoContaDigital {
  ok: boolean
  ambiente?: string
  emisor?: EmisorContaDigital
  series?: { id: number | null; descripcion: string }[]
  serie?: string | null
  catalogos?: Record<string, number>
  producto?: ProductoResumen | null
  clientes?: ClienteResumen[]
  error?: { codigo: string; mensaje: string }
  faltan?: string[]
  empresasDisponibles?: { id: number; rfc: string; nombre: string }[]
}

/** El resultado de sondear si ContaDigital deja listar los CFDI emitidos. */
export interface SondaCfdis {
  ok: boolean
  disponible?: boolean
  ruta?: string | null
  total?: number
  muestra?: Record<string, unknown>[]
  intentos?: { ruta: string; resultado: string }[]
  error?: { codigo: string; mensaje: string }
}

/** Lee el estado de la cuenta de ContaDigital (emisor, timbres, serie, clientes, producto). */
export async function estadoContaDigital(sb: ClienteLily): Promise<EstadoContaDigital> {
  return invocarFn<EstadoContaDigital>(sb, 'contadigital-cuenta', { accion: 'resumen' })
}

/** Sonda: ¿la API deja listar los CFDI ya emitidos (los del portal)? */
export async function sondearCfdisContaDigital(sb: ClienteLily): Promise<SondaCfdis> {
  return invocarFn<SondaCfdis>(sb, 'contadigital-cuenta', { accion: 'cfdis' })
}

// ----------------------- Facturación NOMINATIVA ----------------------------
// Timbrar un FOLIO de venta a un cliente real (persona física o moral), aparte
// de la global. Vive en la Edge Function `contadigital-nominativa`.

/** Un cliente dado de alta en ContaDigital, con su dirección completa. */
export interface ClienteCD {
  id: number
  rfc: string
  razonSocial: string
  regimenFiscal: string | null
  usoCFDI: string | null
  cp: string | null
  calle?: string
  noExterior?: string
  noInterior?: string
  /** La colonia va como «código-nombre» (p. ej. «0095-Miguel Alemán»). */
  colonia?: string
  municipio?: string
  localidad?: string
  /** El texto suele venir vacío; el estado real está en `claveEstado`. */
  estado?: string
  /** Código SAT del estado (p. ej. «YUC»). Es de donde sale el estado legible. */
  claveEstado?: string
  claveMunicipio?: string
  pais?: string
  email?: string
  contacto?: string
}

/** Lo que el servidor sabe de un folio para poder nominarlo. */
export interface FolioFacturable {
  folio: number
  total: number
  fecha: string
  canal: string
  ya_nominada: boolean
  dia_global_timbrado: boolean
}

/** Una factura nominativa guardada. */
export interface FacturaNominativa {
  id: string
  folio_venta: number
  rfc_receptor: string
  nombre_receptor: string | null
  ambiente: string
  uuid: string | null
  serie: string | null
  folio_cfdi: number | null
  uso_cfdi: string | null
  estatus: 'pendiente' | 'timbrada' | 'error' | 'cancelada'
  subtotal: number
  iva: number
  total: number
  pdf_link: string | null
  xml_link: string | null
  mensaje: string | null
  created_at: string
}

/** Los datos para dar de alta un cliente. */
export interface ClienteNuevo {
  rfc: string
  razonSocial: string
  regimenFiscal: string
  usoCFDI: string
  cp: string
  calle: string
  noExterior?: string
  colonia?: string
  municipio?: string
  estado?: string
  email?: string
}

export interface ResultadoClientes {
  ok: boolean
  clientes?: ClienteCD[]
  error?: { codigo: string; mensaje: string }
  faltan?: string[]
}

export interface ResultadoCliente {
  ok: boolean
  cliente?: { id: number; rfc: string; razonSocial: string }
  error?: { codigo: string; mensaje: string }
}

export interface ResultadoNominativa {
  ok: boolean
  factura?: FacturaNominativa
  error?: { codigo: string; mensaje: string }
  faltan?: string[]
}

/**
 * Los clientes de ContaDigital, con TODA su dirección (para elegir a quién
 * facturar y ver sus datos). Los sirve la función chica `contadigital-clientes`.
 */
export async function clientesContaDigital(sb: ClienteLily): Promise<ResultadoClientes> {
  return invocarFn<ResultadoClientes>(sb, 'contadigital-clientes', {})
}

/** Da de alta un cliente (persona física o moral) en ContaDigital. */
export async function agregarClienteContaDigital(sb: ClienteLily, cliente: ClienteNuevo): Promise<ResultadoCliente> {
  return invocarFn<ResultadoCliente>(sb, 'contadigital-nominativa', { accion: 'agregar_cliente', cliente })
}

/** Lo que el servidor sabe de un folio (total, si ya se nominó, si su día ya es global). */
export async function folioFacturable(sb: ClienteLily, folio: number): Promise<FolioFacturable | null> {
  const filas = await rpc<FolioFacturable[] | null>(sb, 'fn_folio_facturable', { p_folio: folio })
  return (filas && filas[0]) ?? null
}

/** Timbra un folio a un cliente (por su RFC). */
export async function timbrarFolio(
  sb: ClienteLily,
  args: { folio: number; rfc: string; uso?: string; ambiente?: 'pro' | 'pruebas' },
): Promise<ResultadoNominativa> {
  return invocarFn<ResultadoNominativa>(sb, 'contadigital-nominativa', {
    accion: 'timbrar_folio', folio: args.folio, rfc: args.rfc, uso: args.uso, ambiente: args.ambiente,
  })
}

/** El historial de facturas nominativas en un rango de fechas. */
export async function facturasNominativasListar(sb: ClienteLily, desde: string, hasta: string): Promise<FacturaNominativa[]> {
  return (await rpc<FacturaNominativa[] | null>(sb, 'fn_facturas_nominativas_listar', { p_desde: desde, p_hasta: hasta })) ?? []
}

// --------------------------- Conciliación (Fei) ---------------------------
//
// ContaDigital manda. Mientras se gastan los timbres de Fei, algunos folios se
// facturan en Fei (fuera del sistema). Para que el global de ContaDigital no
// los vuelva a cobrar, se marcan por folio y el global los descuenta —igual
// que a un nominado—. Ver `20261215130000_facturado_externo_fei.sql`.

export type EstadoFacturacion = 'sin_facturar' | 'nominativa' | 'global' | 'fei'

/** Un folio del periodo con su método y su estado de facturación. */
export interface FolioConciliacion {
  folio: number
  fecha: string
  hora: string
  canal: string
  /** Total de la nota. */
  total: number
  /** La parte de TARJETA (tarjeta + inbursa): lo que el global factura. */
  total_tarjeta: number
  /** Métodos de pago, separados por coma: `efectivo`, `tarjeta`, `tarjeta, efectivo`… */
  metodos: string
  estado: EstadoFacturacion
}

/** La conciliación de un periodo, folio por folio. */
export async function conciliacionPeriodo(
  sb: ClienteLily,
  desde: string,
  hasta: string,
): Promise<FolioConciliacion[]> {
  return (await rpc<FolioConciliacion[] | null>(sb, 'fn_conciliacion_periodo', { p_desde: desde, p_hasta: hasta })) ?? []
}

/** Marca un folio como facturado aparte (Fei): lo saca del global. */
export async function marcarFolioFei(
  sb: ClienteLily,
  folio: number,
  uuid?: string | null,
  folioExterno?: string | null,
): Promise<{ folio: number; estado: string; total_tarjeta: number }> {
  return await rpc(sb, 'fn_folio_facturar_externo', {
    p_folio: folio,
    p_sistema: 'fei',
    p_uuid: uuid ?? null,
    p_folio_externo: folioExterno ?? null,
  })
}

/** Quita la marca de Fei de un folio (vuelve a contar en el global). */
export async function desmarcarFolioFei(
  sb: ClienteLily,
  folio: number,
): Promise<{ folio: number; estado: string }> {
  return await rpc(sb, 'fn_folio_desfacturar_externo', { p_folio: folio })
}

/** El resumen de 4 números del global por periodo. */
export interface ResumenGlobal {
  /** Folios del periodo con algo facturable (terminal o transferencia). */
  folios_periodo: number
  /** Total de ventas por terminal (tarjeta+inbursa) y transferencia. El efectivo va aparte. */
  total_ventas: number
  /** Lo ya facturado (nominado, amparado por otro global, o marcado en Fei). */
  total_facturado: number
  /** Lo que timbraría el global: total_ventas − total_facturado. */
  total_global: number
}

/** El resumen del global de un periodo (para el panel de 4 números). */
export async function resumenGlobalPeriodo(sb: ClienteLily, desde: string, hasta: string): Promise<ResumenGlobal> {
  const filas = await rpc<ResumenGlobal[] | null>(sb, 'fn_facturacion_resumen_periodo', { p_desde: desde, p_hasta: hasta })
  return (filas && filas[0]) ?? { folios_periodo: 0, total_ventas: 0, total_facturado: 0, total_global: 0 }
}

/** El global de un periodo, separado por banco (para facturar por banco). */
export interface ResumenBanco {
  /** `tarjeta` (Banorte) · `inbursa` (Terminal 2) · `transferencia`. */
  metodo: 'tarjeta' | 'inbursa' | 'transferencia'
  ventas: number
  facturado: number
  /** ventas − facturado: lo que de ese banco va al global. */
  para_global: number
}

/** El resumen del global por BANCO (Banorte / Inbursa / Transferencia). */
export async function resumenPorBanco(sb: ClienteLily, desde: string, hasta: string): Promise<ResumenBanco[]> {
  return (await rpc<ResumenBanco[] | null>(sb, 'fn_facturacion_resumen_por_banco', { p_desde: desde, p_hasta: hasta })) ?? []
}
