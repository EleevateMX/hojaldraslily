import { create } from 'zustand'
import {
  precioEnCanal,
  seVendeEnCanal,
} from '@lily/supabase'
import type { ProductoVenta, CanalDeVenta, PreciosDeCanal } from '@lily/supabase'
// Lo que el login guarda de verdad es un EmpleadoSesion (id, nombre, ROL y
// sucursal), no la fila cruda de `empleados`. Estaba tipado como `Empleado`
// —que trae `rol_id`, no `rol`— y por eso quien necesitaba el puesto tenia
// que castear. Se tipa lo que en realidad hay.
import type { EmpleadoSesion } from '@lily/supabase'
import type { Almacen, Caja, CajaCorte } from '@lily/types'

/**
 * Línea del ticket: producto real del catálogo + cantidad.
 * `lineaId` da identidad propia a la línea porque el mismo producto puede
 * ir dos veces en la orden con personalización distinta (un wrap "sin
 * lechuga" y otro normal son líneas separadas, no una de cantidad 2).
 */
export interface LineaCarrito {
  lineaId: string
  producto: ProductoVenta
  cantidad: number
  personalizacion: string | null
}

function nuevaLineaId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `l-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/**
 * El encargo que se está entregando con este ticket.
 *
 * Cuando alguien viene por su encargo y **de paso se lleva otra cosa**, sus
 * renglones entran al carrito como líneas normales y aquí queda anotado de
 * qué encargo venían. Así el cobro sale en UNA orden, un pago y un papel, en
 * vez de dos cobros por la misma visita.
 *
 * Se guarda lo mínimo para pintarlo y para restar: el resto lo recalcula el
 * servidor. El `anticipo` que viaja aquí es para **mostrar** el saldo en
 * pantalla; quien de verdad lo descuenta es `fn_encargo_entregar_con_venta`,
 * que lo lee de la base. Si los dos no coincidieran, el cobro se rechaza —que
 * es exactamente lo que tiene que pasar.
 */
export interface EncargoEnCarrito {
  id: string
  // Null hasta que se cobra: el encargo toma folio al pagarse, no al apartarse.
  folio: number | null
  cliente: string
  anticipo: number
  /**
   * `true` cuando entró por «Cobrar y entregar»: se cobra por el carrito como
   * cualquier encargo, pero al terminar se marca ENTREGADO (pasa al historial),
   * para no tener que darle «Entregar» aparte. `false`/undefined = «Cobrar» a
   * secas, que lo deja «pagado · pendiente de entrega».
   */
  entregar?: boolean
}

/** Descuento manual (autorización de caja) — se suma al `descuento` de la orden. */
export interface DescuentoManual {
  tipo: 'porcentaje' | 'monto'
  valor: number
}

interface PosStore {
  // --- Sesión del cajero ---
  empleado: EmpleadoSesion | null
  iniciarSesion: (empleado: EmpleadoSesion) => void
  cerrarSesion: () => void

  // --- Contexto de caja (bootstrap real: almacén kiosko + caja + corte) ---
  almacen: Almacen | null
  caja: Caja | null
  corte: CajaCorte | null
  setContexto: (ctx: { almacen: Almacen; caja: Caja; corte: CajaCorte | null }) => void
  setCorte: (corte: CajaCorte | null) => void

  /**
   * Canal de venta del ticket. Rappi cobra otra lista de precios: la
   * plataforma se lleva su comisión, así que la pieza de $160 sale en $190.
   *
   * Vive en el store y no en la pantalla de cobro porque el precio tiene que
   * verse desde que se arma el ticket. Y sobre todo: `fn_cobrar_orden` valida
   * el importe contra el total que calcula el servidor, así que si la
   * pantalla mostrara el precio de mostrador y el servidor el de Rappi, el
   * cobro se rechazaría.
   */
  canal: CanalDeVenta
  preciosCanal: PreciosDeCanal
  setCanal: (canal: CanalDeVenta) => void
  setPreciosCanal: (precios: PreciosDeCanal) => void
  /** Lo que cuesta ese producto en el canal activo. */
  precioDe: (p: ProductoVenta) => number

  // --- Orden activa ---
  items: LineaCarrito[]
  descuentoManual: DescuentoManual | null
  /** El encargo que se entrega con este ticket, si lo hay. */
  encargo: EncargoEnCarrito | null
  setEncargo: (e: EncargoEnCarrito | null) => void

  /**
   * La venta que se está MODIFICANDO (cancelar y rearmar). Cuando está puesta,
   * el cajero rearma el ticket y al cobrar se cobra solo la diferencia contra
   * `credito` (lo que ya había pagado). `autorizadoPor` es el gerente del PIN.
   */
  // `encargoId` va cuando lo que se modifica es la venta de un ENCARGO: al
  // cobrar la nueva, el servidor re-liga el encargo a ella y actualiza sus
  // items. Ausente = modificación normal de mostrador (Historial).
  modificacion: { ordenVieja: string; folioVieja: number; credito: number; autorizadoPor: string; encargoId?: string } | null
  setModificacion: (m: { ordenVieja: string; folioVieja: number; credito: number; autorizadoPor: string; encargoId?: string } | null) => void

  /**
   * Nombre opcional para el ticket de mostrador —«¿a nombre de quién?»—, para
   * gritarlo cuando esté listo. NO es un cliente de lealtad ni un encargo:
   * viaja solo como `nombre_cliente` de la orden. En un encargo no se usa (ahí
   * el nombre es el del encargo).
   */
  nombreCliente: string
  setNombreCliente: (n: string) => void

  /**
   * Mete un producto al ticket. `cuantos` existe para las piezas sueltas:
   * "+3 piezas" es un toque, no tres.
   */
  agregarItem: (p: ProductoVenta, personalizacion?: string | null, cuantos?: number) => void
  incrementar: (lineaId: string) => void
  decrementar: (lineaId: string) => void
  quitarItem: (lineaId: string) => void
  setDescuentoManual: (d: DescuentoManual | null) => void
  limpiarOrden: () => void

  // --- Cálculos (reglas de negocio reales) ---
  subtotal: () => number
  descuentoManualMonto: () => number
  descuentoTotal: () => number
  neto: () => number
  /**
   * Lo que de verdad se cobra: el neto menos el anticipo del encargo.
   *
   * Nunca baja de cero: si alguien anticipó de más, se cobra 0 y no se le
   * devuelve dinero por accidente. Devolver es una decisión de la casa, no el
   * efecto colateral de una resta.
   */
  aCobrar: () => number
  totalItems: () => number
}

export const usePosStore = create<PosStore>((set, get) => ({
  empleado: null,

  iniciarSesion: (empleado) => set({ empleado }),

  cerrarSesion: () =>
    set({
      empleado: null,
      almacen: null,
      caja: null,
      corte: null,
      items: [],
      descuentoManual: null,
      nombreCliente: '',
      encargo: null,
      modificacion: null,
    }),

  almacen: null,
  caja: null,
  corte: null,

  setContexto: ({ almacen, caja, corte }) => set({ almacen, caja, corte }),
  setCorte: (corte) => set({ corte }),

  items: [],
  descuentoManual: null,
  encargo: null,
  modificacion: null,

  setEncargo: (encargo) => set({ encargo }),
  setModificacion: (modificacion) => set({ modificacion }),

  agregarItem: (p, personalizacion = null, cuantos = 1) =>
    set((state) => {
      const nota = personalizacion?.trim() || null
      // Nunca menos de una: un "+0 piezas" dejaria una linea vacia en el
      // ticket, que es peor que no haber tocado nada.
      const n = Math.max(1, Math.floor(cuantos))
      // Solo se agrupa con una línea existente del mismo producto si ambas
      // van sin personalización; con nota distinta va como línea aparte.
      const i = state.items.findIndex(
        (l) => l.producto.id === p.id && !l.personalizacion && !nota,
      )
      if (i >= 0) {
        const items = [...state.items]
        items[i] = { ...items[i], cantidad: items[i].cantidad + n }
        return { items }
      }
      return {
        items: [
          ...state.items,
          { lineaId: nuevaLineaId(), producto: p, cantidad: n, personalizacion: nota },
        ],
      }
    }),

  incrementar: (lineaId) =>
    set((state) => ({
      items: state.items.map((l) =>
        l.lineaId === lineaId ? { ...l, cantidad: l.cantidad + 1 } : l,
      ),
    })),

  decrementar: (lineaId) =>
    set((state) => {
      const items = state.items
        .map((l) => (l.lineaId === lineaId ? { ...l, cantidad: l.cantidad - 1 } : l))
        .filter((l) => l.cantidad > 0)
      return { items, encargo: items.length === 0 ? null : state.encargo }
    }),

  // Vaciar el ticket suelta el encargo.
  //
  // Si no, el encargo se queda pegado a un carrito vacío: el cajero quita las
  // líneas, empieza a cobrarle a otra persona, y esa venta cerraría el encargo
  // de alguien más —y le descontaría su anticipo—. Un carrito sin líneas ya no
  // es la entrega de nadie.
  quitarItem: (lineaId) =>
    set((state) => {
      const items = state.items.filter((l) => l.lineaId !== lineaId)
      return { items, encargo: items.length === 0 ? null : state.encargo }
    }),

  setDescuentoManual: (descuentoManual) => set({ descuentoManual }),

  nombreCliente: '',
  setNombreCliente: (nombreCliente) => set({ nombreCliente }),

  limpiarOrden: () =>
    // El canal vuelve a mostrador a proposito: dejarlo en Rappi despues de
    // cobrar le cobraria el precio de plataforma al siguiente cliente que
    // llegue al mostrador.
    set({
      canal: 'pos',
      items: [],
      descuentoManual: null,
      nombreCliente: '',
      // El encargo se suelta con el ticket. Dejarlo pegado le cobraría el
      // encargo de alguien más al siguiente cliente del mostrador, que es el
      // mismo daño que dejar el canal en Rappi.
      encargo: null,
      // La modificación también se suelta: ya se cobró, o se abandonó.
      modificacion: null,
    }),

  canal: 'pos',
  preciosCanal: {},
  // Al cambiar de canal se sacan del ticket las lineas que no se venden en el
  // canal nuevo. Dejarlas seria dejar armada una orden que `fn_crear_orden` va
  // a rechazar entera -- y el rechazo llega hasta el cobro, con el cliente
  // enfrente. Mas vale que la linea desaparezca al tocar "Rappi" que despues.
  setCanal: (canal) =>
    set((estado) => ({
      canal,
      items: estado.items.filter((l) => seVendeEnCanal(l.producto, canal, estado.preciosCanal)),
    })),
  setPreciosCanal: (preciosCanal) => set({ preciosCanal }),
  precioDe: (p) => precioEnCanal(p, get().canal, get().preciosCanal),

  subtotal: () => {
    const { items, canal, preciosCanal } = get()
    return items.reduce((s, l) => s + precioEnCanal(l.producto, canal, preciosCanal) * l.cantidad, 0)
  },

  // Ítems elegibles para un cupón: el de cumpleaños se limita a lo que hace
  // la casa (lo que va a la estación de alimentos); los demás, a cualquier
  // cosa del ticket.
  //
  // Antes esto pedía la categoría llamada exactamente 'Shakes'. En una
  // panadería esa categoría no existe, así que la lista salía vacía y el
  // cupón de cumpleaños regalaba $0: se podía canjear y no descontaba nada,
  // sin ningún aviso. Se compara por ESTACIÓN, que no cambia aunque a los
  // menús les cambien el nombre.
  descuentoManualMonto: () => {
    const { descuentoManual } = get()
    if (!descuentoManual) return 0
    const sub = get().subtotal()
    if (descuentoManual.tipo === 'porcentaje') {
      return Math.min(sub, sub * (descuentoManual.valor / 100))
    }
    return Math.min(descuentoManual.valor, sub)
  },

  // El unico descuento que queda: el que autoriza gerencia con su PIN.
  //
  // Los cupones y las promos se fueron con la lealtad, y no por descuido: los
  // cupones se EMITEN a un cliente de lealtad (cumpleanos, premio de sellos) y
  // las promos se segmentaban por cliente (`fn_promos_cliente`). Sin clientes
  // de lealtad no hay a quien emitirselos ni a quien aplicarselas: lo que
  // quedaba eran dos campos que nunca se iban a llenar.
  descuentoTotal: () => get().descuentoManualMonto(),

  neto: () => Math.max(0, get().subtotal() - get().descuentoTotal()),

  aCobrar: () => Math.max(0, get().neto() - (get().encargo?.anticipo ?? 0)),

  totalItems: () => get().items.reduce((s, l) => s + l.cantidad, 0),
}))
