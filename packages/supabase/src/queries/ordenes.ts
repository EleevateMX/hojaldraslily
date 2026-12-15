import type {
  Orden,
  OrdenInsert,
  Pago,
  PagoInsert,
  MetodoPago,
} from '@lily/types'
import type { ClienteLily } from '../client'

export interface NuevaOrdenItem {
  producto_id: string
  cantidad: number
  /**
   * @deprecated ya no se envía a la base: el precio real se recalcula en
   * el servidor desde `productos.precio` (fn_crear_orden). Se conserva el
   * campo en la interfaz solo por compatibilidad de las apps que ya lo
   * llenan al armar el carrito; se ignora silenciosamente.
   */
  precio_unitario?: number
  personalizacion?: string | null
  /**
   * Etiqueta que pone el cliente para poder referirse a esta línea antes de
   * que exista en la base. El servidor genera el uuid real; esto solo sirve
   * para resolver `padre_linea` dentro del mismo envío.
   */
  linea?: string
  /**
   * Si esta línea es un extra, la `linea` del producto al que acompaña.
   * Sin esto, la base no sabe de cuál pan son los extras — y con dos panes
   * en el pedido, la comanda se los pega al equivocado.
   */
  padre_linea?: string | null
}

// rpc no está en los tipos generados; se castea el nombre (mismo patrón que empleados.ts).
type RpcFn = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
async function rpc<T>(sb: ClienteLily, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (sb.rpc as unknown as RpcFn)(fn, args)
  if (error) throw error
  return data as T
}

/**
 * Crea la orden con sus items en estado pendiente (sin pagar), en una sola
 * transacción atómica del lado del servidor (RPC `fn_crear_orden`). El
 * precio de cada línea y el total se RECALCULAN en la base desde
 * `productos.precio` — el cliente ya no puede mandar un precio ni un total
 * manipulado (ver docs/auditoria-produccion.md, hallazgos C1/C2/A1).
 */
export async function crearOrden(
  sb: ClienteLily,
  // `nombre_cliente` va aparte del tipo generado: es "a nombre de quién va
  // el pedido" (para gritar/etiquetar), independiente de la ficha de lealtad.
  orden: OrdenInsert & { nombre_cliente?: string | null },
  items: NuevaOrdenItem[],
): Promise<Orden> {
  return rpc<Orden>(sb, 'fn_crear_orden', {
    p_sucursal_id: orden.sucursal_id ?? null,
    p_almacen_id: orden.almacen_id ?? null,
    p_canal: orden.canal,
    p_items: items.map((i) => ({
      producto_id: i.producto_id,
      cantidad: i.cantidad,
      personalizacion: i.personalizacion ?? null,
      ...(i.linea ? { linea: i.linea } : {}),
      ...(i.padre_linea ? { padre_linea: i.padre_linea } : {}),
    })),
    p_corte_id: orden.corte_id ?? null,
    p_empleado_id: orden.empleado_id ?? null,
    p_cliente_id: orden.cliente_id ?? null,
    p_descuento: orden.descuento ?? 0,
    p_es_demo: orden.es_demo ?? false,
    p_nombre_cliente: orden.nombre_cliente ?? null,
  })
}

/**
 * Registra un pago en estado `pendiente` (inofensivo: no dispara nada).
 * Aprobar un pago (estado='aprobado') SOLO puede hacerse vía `cobrarOrden`
 * (RPC `fn_cobrar_orden`, que valida el monto contra el total real de la
 * orden); la base rechaza cualquier INSERT directo con estado='aprobado'.
 */
export async function registrarPago(sb: ClienteLily, pago: PagoInsert): Promise<Pago> {
  const { data, error } = await sb.from('pagos').insert({ ...pago, estado: 'pendiente' }).select().single()
  if (error) throw error
  return data
}

/**
 * Atajo del flujo de caja: pago inmediato aprobado (efectivo/manual), vía
 * la RPC `fn_cobrar_orden` — idempotente (un reintento o doble clic nunca
 * crea un segundo pago aprobado) y valida que `monto` coincida con el
 * total real de la orden calculado por el servidor.
 *
 * `opts.idempotencyKey`: opcional, UUID generado por el cliente por
 * intento de cobro. Si el mismo intento se reenvía (timeout de red, doble
 * tap), se devuelve el pago ya creado en vez de duplicarlo.
 */
export async function cobrarOrden(
  sb: ClienteLily,
  ordenId: string,
  metodo: MetodoPago,
  monto: number,
  opts: { referencia?: string; autorizadoPor?: string; idempotencyKey?: string } = {},
): Promise<Pago> {
  return rpc<Pago>(sb, 'fn_cobrar_orden', {
    p_orden_id: ordenId,
    p_metodo: metodo,
    p_monto: monto,
    p_referencia: opts.referencia ?? null,
    p_autorizado_por: opts.autorizadoPor ?? null,
    p_idempotency_key: opts.idempotencyKey ?? null,
  })
}

/**
 * Cobra una orden repartida entre efectivo y tarjeta.
 *
 * «Le doy $200 en efectivo y el resto con tarjeta» pasa todos los días en un
 * mostrador. Hasta hoy había que mentir —cobrar todo de un lado— y el corte
 * mostraba efectivo que no estaba en el cajón, o al revés.
 *
 * Queda **un solo pago aprobado** con su desglose, no dos pagos: el índice
 * `uq_pagos_un_aprobado_por_orden` es lo que hace imposible el doble cobro y
 * no se afloja para caber aquí. El corte lee el desglose, así que la parte en
 * efectivo sí cuenta como efectivo y el cajón cuadra.
 *
 * Las dos partes tienen que sumar el total que calculó el servidor; si no,
 * rebota, igual que un cobro normal con el monto cambiado.
 */
export async function cobrarOrdenMixto(
  sb: ClienteLily,
  ordenId: string,
  efectivo: number,
  tarjeta: number,
  opts: {
    metodoTarjeta?: 'tarjeta' | 'clip'
    referencia?: string
    autorizadoPor?: string
    idempotencyKey?: string
  } = {},
): Promise<Pago> {
  return rpc<Pago>(sb, 'fn_cobrar_orden_mixto', {
    p_orden_id: ordenId,
    p_efectivo: efectivo,
    p_tarjeta: tarjeta,
    p_metodo_tarjeta: opts.metodoTarjeta ?? 'tarjeta',
    p_referencia: opts.referencia ?? null,
    p_autorizado_por: opts.autorizadoPor ?? null,
    p_idempotency_key: opts.idempotencyKey ?? null,
  })
}

/**
 * El folio YA asignado de una orden. Desde 20261126 el folio se pone al
 * COBRARSE (no al crear el ticket), para que un cobro que no se completa
 * —tarjeta declinada, intento abandonado— no se coma un número. Así que la
 * caja lee el folio con esto JUSTO ANTES de imprimir, cuando la orden ya se
 * pagó y el folio existe. Devuelve null si todavía no tiene (no debería pasar
 * en el momento de imprimir una venta ya cobrada).
 */
export async function folioDeOrden(sb: ClienteLily, ordenId: string): Promise<number | null> {
  // NUNCA truena: esto se llama DESPUÉS de que el cobro ya pasó, así que un
  // parpadeo de red aquí no debe verse como «falló el cobro» (el cajero
  // recobraría y sería doble cargo). Si no se pudo leer, devuelve null y quien
  // llama usa el folio de respaldo.
  try {
    const f = await rpc<number | null>(sb, 'fn_folio_de_orden', { p_orden_id: ordenId })
    return f ?? null
  } catch {
    return null
  }
}

export async function cancelarOrden(sb: ClienteLily, ordenId: string): Promise<void> {
  const { error } = await sb.from('ordenes').update({ estado: 'cancelada' }).eq('id', ordenId)
  if (error) throw error
}

/** Una venta del turno, para el «Historial de tickets» de la caja. */
export interface VentaDelTurno {
  id: string
  folio: number
  created_at: string
  total: number
  metodo_pago: MetodoPago | null
  canal: string
  pagado: boolean
  estado: string
  cancelada_motivo: string | null
  modificada_en: string | null
  items: { nombre: string; cantidad: number; precio: number }[]
}

/** Lo que devuelve una modificación: el folio nuevo y los montos para el ticket. */
export interface ResultadoModificacion {
  orden_id: string
  folio: number
  total_nuevo: number
  credito: number
  diferencia: number
}

/**
 * Modifica una venta del turno: la reemplaza por una con los `items` nuevos y
 * cobra la diferencia. El crédito (lo que ya había pagado) se aplica como
 * anticipo. Atómico en el servidor. `autorizadoPor` es el gerente del PIN.
 */
export async function cobrarModificacion(
  sb: ClienteLily,
  ordenVieja: string,
  items: { producto_id: string; cantidad: number }[],
  metodo: MetodoPago,
  autorizadoPor: string,
  canal: 'pos' | 'rappi' = 'pos',
  descuento = 0,
  // Cuando la venta modificada es la de un encargo: el servidor re-liga el
  // encargo a la orden nueva y actualiza sus items.
  encargoId?: string,
): Promise<ResultadoModificacion> {
  const filas = await rpc<ResultadoModificacion[]>(sb, 'fn_cobrar_modificacion', {
    p_orden_vieja: ordenVieja,
    p_items: items,
    p_metodo: metodo,
    p_autorizado_por: autorizadoPor,
    p_canal: canal,
    p_descuento: descuento,
    p_encargo_id: encargoId ?? undefined,
  })
  return filas[0]
}

/** Lo vendido (y lo cancelado) del turno, de lo más reciente a lo más viejo. */
export async function ventasDelTurno(sb: ClienteLily, corteId: string): Promise<VentaDelTurno[]> {
  return (await rpc<VentaDelTurno[] | null>(sb, 'fn_ventas_del_turno', { p_corte_id: corteId })) ?? []
}

/**
 * TODAS las ventas por rango de fecha (en Mérida), no solo el turno abierto.
 * De solo lectura: cancelar/modificar sigue siendo cosa del turno actual. Para
 * que la caja pueda consultar las ventas de días anteriores aunque el turno de
 * hoy esté vacío. Fechas en 'YYYY-MM-DD' o null para sin tope.
 */
export async function ventasHistorial(
  sb: ClienteLily,
  desde: string | null = null,
  hasta: string | null = null,
  limite = 500,
): Promise<VentaDelTurno[]> {
  return (
    (await rpc<VentaDelTurno[] | null>(sb, 'fn_ventas_historial', {
      p_desde: desde,
      p_hasta: hasta,
      p_limite: limite,
    })) ?? []
  )
}

/**
 * Cancela (devuelve) una venta del turno actual.
 *
 * `autorizadoPor` es el empleado de gerencia que metió su PIN. El inventario
 * se restaura solo y el pago deja de contar en el corte; la devolución del
 * dinero es física, en el mostrador.
 */
export async function cancelarVentaDelTurno(
  sb: ClienteLily,
  ordenId: string,
  motivo: string,
  autorizadoPor: string,
): Promise<void> {
  await rpc(sb, 'fn_cancelar_orden', {
    p_orden_id: ordenId,
    p_motivo: motivo,
    p_autorizado_por: autorizadoPor,
  })
}

/**
 * Nombres de pedido más usados, para los chips de la pantalla de pago.
 *
 * No hay tabla de nombres: se aprenden solos de `ordenes.nombre_cliente`,
 * así que cada venta con nombre hace más lista la siguiente. Vienen los más
 * frecuentes primero y sin demos ni textos que no parecen nombre.
 */
export async function nombresPedidoFrecuentes(sb: ClienteLily, limite = 30): Promise<string[]> {
  const filas = await rpc<Array<{ nombre: string; veces: number }>>(
    sb, 'fn_nombres_pedido_frecuentes', { p_limite: limite },
  )
  return (filas ?? []).map((f) => f.nombre)
}

// ------------------------- historial de pedidos ----------------------

export interface HistorialExtra {
  nombre: string
  cantidad: number
}

export interface HistorialItem {
  cantidad: number
  nombre: string
  personalizacion: string | null
  extras: HistorialExtra[]
}

export interface PedidoHistorial {
  folio: number
  /** Null cuando el pedido se levantó sin nombre. */
  nombre: string | null
  total: number
  /** Hora local de la sucursal, 'HH:MM'. */
  hora: string
  items: HistorialItem[]
}

/**
 * Los últimos pedidos pagados (RPC `fn_historial_pedidos`): folio, nombre,
 * hora y renglones con sus extras. Va por RPC y no por SELECT porque el
 * kiosko puede estar como anon y las tablas de órdenes no se abren para
 * eso — la función devuelve solo lo que esta pantalla enseña, tope 10.
 */
export async function historialPedidos(sb: ClienteLily, limite = 5): Promise<PedidoHistorial[]> {
  return rpc<PedidoHistorial[]>(sb, 'fn_historial_pedidos', { p_limite: limite })
}

// --------------------------- panel en vivo ---------------------------

export interface PanelEnVivo {
  ahora: string
  dia: { ordenes: number; total: number; ticket: number }
  /** Lo pagado desde que se abrió la caja (o desde medianoche sin corte). */
  turno: { ordenes: number; total: number }
  /** Suma aprobada de hoy por método: {efectivo: 1855, clip: 586.5, ...} */
  por_metodo: Record<string, number>
  corte: { desde: string; fondo: number; abrio: string | null } | null
  en_cocina: { estacion: string; estado: string; folio: number; nombre: string | null; minutos: number }[]
  pedidos_recientes: { folio: number; nombre: string | null; hora: string; total: number; canal: string; items: string }[]
  top_productos: { nombre: string; cantidad: number }[]
  impresoras: { nombre: string; en_linea: boolean; ultima_impresion: string | null; version: string | null }[]
  /** Trabajos de impresión esperando >90 s: 0 = el papel fluye. */
  impresion_atorada: number
  /** Bitácora del día (máx 40, más nuevo primero): cobros, comandas, impresiones, caja. */
  registro: { ts: string; hora: string; tipo: string; texto: string }[]
}

/**
 * La foto del momento para el panel "En vivo" del Admin (RPC
 * `fn_panel_en_vivo`). Un solo viaje con todo; el servidor exige
 * fn_es_jefe() — a cualquier otro le truena, no le regresa datos vacíos.
 */
export async function panelEnVivo(sb: ClienteLily, todosLosPedidos = false): Promise<PanelEnVivo> {
  return rpc<PanelEnVivo>(sb, 'fn_panel_en_vivo', { p_todos_los_pedidos: todosLosPedidos })
}
