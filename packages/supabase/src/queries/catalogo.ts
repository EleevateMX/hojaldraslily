import type {
  Insumo,
  InsumoInsert,
  InsumoUpdate,
  InsumoCategoria,
  Producto,
  ProductoInsert,
  ProductoUpdate,
  Categoria,
  Cocina,
  Receta,
  RecetaInsert,
  ComboVista,
} from '@lily/types'
import type { ClienteLily } from '../client'
// El tamano de molde ya esta tipado donde se manda a hacer; una sola fuente.
import type { Molde } from './produccion'

// ------------------------------ insumos ------------------------------

export async function listarInsumos(sb: ClienteLily): Promise<Insumo[]> {
  const { data, error } = await sb
    .from('insumos')
    .select('*')
    .eq('activo', true)
    .order('tipo')
    .order('nombre')
  if (error) throw error
  return data
}

export async function crearInsumo(sb: ClienteLily, insumo: InsumoInsert): Promise<Insumo> {
  const { data, error } = await sb.from('insumos').insert(insumo).select().single()
  if (error) throw error
  return data
}

export async function actualizarInsumo(
  sb: ClienteLily,
  id: string,
  cambios: InsumoUpdate,
): Promise<Insumo> {
  const { data, error } = await sb.from('insumos').update(cambios).eq('id', id).select().single()
  if (error) throw error
  return data
}

/** Baja lógica: nunca se borra un insumo (histórico de recetas/kardex). */
export async function desactivarInsumo(sb: ClienteLily, id: string): Promise<void> {
  const { error } = await sb.from('insumos').update({ activo: false }).eq('id', id)
  if (error) throw error
}

export async function listarInsumoCategorias(sb: ClienteLily): Promise<InsumoCategoria[]> {
  const { data, error } = await sb.from('insumo_categorias').select('*').eq('activa', true).order('nombre')
  if (error) throw error
  return data
}

// ------------------------------ productos ----------------------------

export async function listarProductos(sb: ClienteLily): Promise<Producto[]> {
  const { data, error } = await sb.from('productos').select('*').eq('activo', true).order('nombre')
  if (error) throw error
  return data
}

export async function crearProducto(sb: ClienteLily, producto: ProductoInsert): Promise<Producto> {
  const { data, error } = await sb.from('productos').insert(producto).select().single()
  if (error) throw error
  return data
}

export async function actualizarProducto(
  sb: ClienteLily,
  id: string,
  cambios: ProductoUpdate,
): Promise<Producto> {
  const { data, error } = await sb.from('productos').update(cambios).eq('id', id).select().single()
  if (error) throw error
  return data
}

/**
 * Sube la foto de un producto al bucket público `productos` y deja la URL
 * en `productos.imagen_url` (que POS y Kiosko ya renderizan).
 * El nombre incluye un sufijo de tiempo para que al reemplazar la foto el
 * navegador no siga mostrando la anterior por caché.
 */
export async function subirFotoProducto(
  sb: ClienteLily,
  productoId: string,
  archivo: File,
): Promise<string> {
  const ext = (archivo.name.split('.').pop() ?? 'jpg').toLowerCase()
  const ruta = `${productoId}/${Date.now()}.${ext}`
  const { error: upError } = await sb.storage
    .from('productos')
    .upload(ruta, archivo, { upsert: true, contentType: archivo.type })
  if (upError) throw upError

  const { data } = sb.storage.from('productos').getPublicUrl(ruta)
  const url = data.publicUrl
  const { error } = await sb.from('productos').update({ imagen_url: url }).eq('id', productoId)
  if (error) throw error
  return url
}

/** Quita la foto del producto (deja el emoji por defecto del catálogo). */
export async function quitarFotoProducto(sb: ClienteLily, productoId: string): Promise<void> {
  const { error } = await sb.from('productos').update({ imagen_url: null }).eq('id', productoId)
  if (error) throw error
}

export async function listarCategorias(sb: ClienteLily): Promise<Categoria[]> {
  const { data, error } = await sb.from('categorias').select('*').eq('activa', true).order('orden').order('nombre')
  if (error) throw error
  return data
}

/** Baja lógica de producto: no se borra (histórico de órdenes/recetas). */
export async function desactivarProducto(sb: ClienteLily, id: string): Promise<void> {
  const { error } = await sb.from('productos').update({ activo: false }).eq('id', id)
  if (error) throw error
}

export async function crearCategoria(
  sb: ClienteLily,
  cat: { nombre: string; cocina_id: string },
): Promise<Categoria> {
  const { data, error } = await sb.from('categorias').insert(cat).select().single()
  if (error) throw error
  return data
}

/** Renombrar, cambiar de estación o reordenar una categoría. */
export async function actualizarCategoria(
  sb: ClienteLily,
  id: string,
  cambios: { nombre?: string; cocina_id?: string; orden?: number },
): Promise<void> {
  const { error } = await sb.from('categorias').update(cambios).eq('id', id)
  if (error) throw error
}

export async function listarCocinas(sb: ClienteLily): Promise<Cocina[]> {
  const { data, error } = await sb.from('cocinas').select('*').order('nombre')
  if (error) throw error
  return data
}

// ------------------------- catálogo para venta -----------------------
// Producto con su categoría y la cocina/estación a la que ruta.
export interface ProductoVenta extends Producto {
  categorias: {
    id: string
    nombre: string
    orden: number
    /** Interruptor del dia: ver `menuApagado`. */
    activa?: boolean
    cocinas: { id: string; nombre: string; slug: string } | null
  } | null
}

/**
 * ¿Este producto pertenece a un menu que hoy esta apagado?
 *
 * `categorias.activa` es el interruptor con el que la gerencia abre y cierra
 * un menu completo desde Admin ("Por encargo" prendido solo cuando hay quien
 * lo hornee, "Temporada" solo en su temporada). Es la UNICA bandera del
 * catalogo que fn_sync_app_data no toca, asi que sobrevive a cada guardado de
 * Costeos: apagar por producto no serviria de nada porque el siguiente
 * guardado lo revive (ver CLAUDE.md, seccion 4).
 *
 * Falla ABIERTO a proposito: un producto sin categoria, o una categoria que
 * la consulta no trajo, se vende. Esconder producto por un dato que falta es
 * peor que mostrarlo de mas.
 */
export function menuApagado(p: ProductoVenta): boolean {
  return p.categorias?.activa === false
}

/**
 * Catálogo activo con categoría y cocina anidada (POS, kiosko, admin).
 * Excluye los extras: no son tarjetas del catálogo, se ofrecen solo
 * dentro del producto al que pertenecen (ver `listarExtrasDeProducto`).
 */
export async function listarProductosParaVenta(sb: ClienteLily): Promise<ProductoVenta[]> {
  const { data, error } = await sb
    .from('productos')
    .select('*, categorias(id, nombre, orden, activa, cocinas(id, nombre, slug))')
    .eq('activo', true)
    .eq('es_extra', false)
    .order('orden')
    .order('nombre')
  if (error) throw error
  // El filtro va aqui y no en la consulta: con `categorias!inner` un producto
  // sin categoria desapareceria del menu sin que nadie lo apagara.
  return (data as unknown as ProductoVenta[]).filter((p) => !menuApagado(p))
}

/** Catálogo activo de una estación de cocina ('alimentos' | 'bebidas'). */
export async function listarProductosPorCocina(
  sb: ClienteLily,
  cocinaSlug: string,
): Promise<ProductoVenta[]> {
  const { data, error } = await sb
    .from('productos')
    .select('*, categorias!inner(id, nombre, orden, activa, cocinas!inner(id, nombre, slug))')
    .eq('activo', true)
    .eq('categorias.cocinas.slug', cocinaSlug)
    .order('nombre')
  if (error) throw error
  return (data as unknown as ProductoVenta[]).filter((p) => !menuApagado(p))
}

// ------------------------------ recetas ------------------------------

export async function obtenerReceta(sb: ClienteLily, productoId: string): Promise<Receta[]> {
  const { data, error } = await sb.from('recetas').select('*').eq('producto_id', productoId)
  if (error) throw error
  return data
}

/**
 * Reemplaza la receta completa de un producto (borra líneas anteriores
 * e inserta las nuevas). Las cantidades van en la unidad del insumo.
 */
export async function guardarReceta(
  sb: ClienteLily,
  productoId: string,
  lineas: Omit<RecetaInsert, 'producto_id'>[],
): Promise<void> {
  const { error: delError } = await sb.from('recetas').delete().eq('producto_id', productoId)
  if (delError) throw delError
  if (lineas.length === 0) return
  const { error } = await sb
    .from('recetas')
    .insert(lineas.map((l) => ({ ...l, producto_id: productoId })))
  if (error) throw error
}

// ------------------------------- combos -------------------------------
// Un combo es un producto normal (`productos.es_combo = true`) compuesto
// de otros productos vía `combo_items`. Su receta se materializa sola en
// el servidor (triggers, ver supabase/migrations/costeo_combos_productos.sql)
// — aquí solo se gestiona la cabecera y los componentes.

/** Todos los combos (activos e inactivos, para poder gestionarlos). */
export async function listarCombos(sb: ClienteLily): Promise<ComboVista[]> {
  const { data, error } = await sb.from('vw_combos').select('*').order('nombre')
  if (error) throw error
  return data
}

export async function crearCombo(
  sb: ClienteLily,
  combo: { nombre: string; precio: number; categoria_id: string | null },
): Promise<Producto> {
  const { data, error } = await sb
    .from('productos')
    .insert({ ...combo, es_combo: true })
    .select()
    .single()
  if (error) throw error
  return data
}

/**
 * Agrega un producto como componente del combo, o actualiza su cantidad
 * si ya estaba agregado. El servidor valida que todos los componentes
 * sean de la misma estación (cocina) y recalcula la receta del combo.
 */
export async function agregarComponenteCombo(
  sb: ClienteLily,
  comboId: string,
  productoId: string,
  cantidad: number,
): Promise<void> {
  const { error } = await sb
    .from('combo_items')
    .upsert({ combo_id: comboId, producto_id: productoId, cantidad }, { onConflict: 'combo_id,producto_id' })
  if (error) throw error
}

export async function quitarComponenteCombo(
  sb: ClienteLily,
  comboId: string,
  productoId: string,
): Promise<void> {
  const { error } = await sb
    .from('combo_items')
    .delete()
    .eq('combo_id', comboId)
    .eq('producto_id', productoId)
  if (error) throw error
}

// ------------------------------- extras -------------------------------
// Un extra es un producto normal (`es_extra = true`) con receta 1:1 contra
// el insumo que consume — al venderlo descuenta inventario y cuesta igual
// que cualquier producto. `producto_extras` dice cuáles se ofrecen en cuál
// alimento. Ver supabase/migrations/catalogo_suplementos_y_extras.sql
// (el nombre del archivo es historico: viene del catalogo original).

export interface ExtraDeProducto {
  producto_id: string
  extra_id: string
  nombre: string
  /** Precio efectivo EN ESTE producto (el sobreprecio del vínculo, si tiene). */
  precio: number
  /**
   * Extras del mismo producto que comparten grupo se eligen entre sí, uno
   * solo (así se ofrece "americano frío o caliente" dentro de un paquete).
   * Null = adicional suelto, con cantidad.
   */
  grupo: string | null
  /**
   * Marca del extra, cuando la tiene. Es un dato, no un recorte del nombre:
   * dos marcas que empiezan igual se confundirían si se adivinara por texto.
   */
  marca: string | null
  activo: boolean
}

/**
 * Los productos extra en sí (los que `listarProductosParaVenta` excluye).
 * El POS los necesita para poder meterlos al ticket cuando el cajero los
 * elige dentro de un alimento.
 */
export async function listarProductosExtra(sb: ClienteLily): Promise<ProductoVenta[]> {
  const { data, error } = await sb
    .from('productos')
    .select('*, categorias(id, nombre, orden, cocinas(id, nombre, slug))')
    .eq('activo', true)
    .eq('es_extra', true)
    .order('nombre')
  if (error) throw error
  return data as unknown as ProductoVenta[]
}

/** Extras ofrecidos por producto (todos de una, para cachear en el POS). */
export async function listarExtras(sb: ClienteLily): Promise<ExtraDeProducto[]> {
  const { data, error } = await sb
    .from('vw_producto_extras')
    .select('*')
    .eq('activo', true)
    .order('nombre')
  if (error) throw error
  return data as unknown as ExtraDeProducto[]
}

/** Ingredientes de un producto que pueden ofrecerse como extra, con su costo real. */
export interface IngredienteExtraible {
  insumo_id: string
  nombre: string
  unidad: string
  cantidad_receta: number
  costo_unitario: number
  costo_en_receta: number
  ya_es_extra: boolean
}

export async function extrasDisponibles(
  sb: ClienteLily,
  productoId: string,
): Promise<IngredienteExtraible[]> {
  const { data, error } = await (sb.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: unknown }>)('fn_extras_disponibles', {
    p_producto_id: productoId,
  })
  if (error) throw error
  return (data ?? []) as IngredienteExtraible[]
}

/** Crea/actualiza el extra de un insumo y lo ofrece en ese producto. */
export async function guardarExtra(
  sb: ClienteLily,
  input: { productoId: string; insumoId: string; nombre: string; precio: number; cantidad?: number | null },
): Promise<void> {
  const { error } = await (sb.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ error: unknown }>)('fn_guardar_extra', {
    p_producto_id: input.productoId,
    p_insumo_id: input.insumoId,
    p_nombre: input.nombre,
    p_precio: input.precio,
    p_cantidad: input.cantidad ?? null,
  })
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Extras del catálogo — autoservicio del Admin
// ---------------------------------------------------------------------------
// Distintos de los extras de alimentos: no llevan insumo de receta (no
// descuentan inventario) y se ofrecen en bloque — el mismo extra puede ir
// en todo lo que hornea la casa o solo en una pieza.

export interface ExtraBebidaAdmin {
  id: string
  nombre: string
  precio: number
  activo: boolean
  /** En cuántos productos se ofrece. 0 = existe pero no aparece en ningún lado. */
  ligado_a: number
}

type RpcCatalogo = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>

/** Todos los extras de bebida, incluidos los apagados (para poder volver a prenderlos). */
export async function listarExtrasBebidaAdmin(sb: ClienteLily): Promise<ExtraBebidaAdmin[]> {
  const { data, error } = await (sb.rpc as unknown as RpcCatalogo)('fn_extras_bebida_admin', {})
  if (error) throw error
  return (data ?? []) as ExtraBebidaAdmin[]
}

/**
 * Crea (o repara) un extra de bebida y lo liga a sus productos. Idempotente:
 * guardar dos veces el mismo nombre no duplica — reutiliza y re-liga.
 * `aplicar`: 'shakes' = todo lo que hornea la casa · 'clasico' = solo la
 * pieza clásica. Los dos valores los espera la función de la base y por eso
 * se conservan; en pantalla se leen como "Todas las hojaldras" y "Solo la
 * clásica".
 */
export async function guardarExtraBebida(
  sb: ClienteLily,
  input: { nombre: string; precio: number; aplicar: 'shakes' | 'clasico' },
): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_extra_bebida_guardar', {
    p_nombre: input.nombre,
    p_precio: input.precio,
    p_aplicar: input.aplicar,
  })
  if (error) throw error
}

/**
 * Prende o apaga un extra al momento ("ya no tenemos ese sabor"). Apagado
 * desaparece del kiosko en la siguiente carga; sus vínculos se conservan,
 * así que volver a prenderlo lo deja exactamente como estaba.
 */
export async function activarExtraBebida(sb: ClienteLily, id: string, activo: boolean): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_extra_bebida_activar', {
    p_id: id,
    p_activo: activo,
  })
  if (error) throw error
}

/** Un renglón del panel "dónde se ofrece": cada bebida activa, con su palomita. */
export interface ProductoDeExtra {
  producto_id: string
  nombre: string
  categoria: string
  ofrecido: boolean
  /** Sobreprecio propio en ESTE producto; null = cobra el precio del extra. */
  precio_propio: number | null
  /** El precio normal del extra, para mostrarlo como referencia. */
  precio_base: number
  grupo: string | null
}

/**
 * Todas las bebidas activas y si ofrecen o no el extra dado. La lista es
 * "todo lo activo de la estación de bebidas", no una fija: un producto nuevo
 * capturado en costeo aparece aquí solo, listo para ligarle sus bases.
 */
export async function productosDeExtra(sb: ClienteLily, extraId: string): Promise<ProductoDeExtra[]> {
  const { data, error } = await (sb.rpc as unknown as RpcCatalogo)('fn_extra_bebida_productos', {
    p_extra_id: extraId,
  })
  if (error) throw error
  return (data ?? []) as ProductoDeExtra[]
}

/** Prende o apaga el extra en UN producto. */
export async function vincularExtraBebida(
  sb: ClienteLily,
  extraId: string,
  productoId: string,
  ofrecer: boolean,
): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_extra_bebida_vincular', {
    p_extra_id: extraId,
    p_producto_id: productoId,
    p_ofrecer: ofrecer,
  })
  if (error) throw error
}

/**
 * Precio de ESTE extra en ESTE producto. `null` devuelve el vínculo a
 * cobrar el precio normal del extra.
 *
 * Es lo que hace que el mismo extra cueste $10 en una pieza y $0 en otra,
 * sin tener que duplicar productos para cada combinación.
 */
export async function precioExtraEnProducto(
  sb: ClienteLily,
  extraId: string,
  productoId: string,
  precio: number | null,
): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_extra_bebida_precio', {
    p_extra_id: extraId,
    p_producto_id: productoId,
    p_precio: precio,
  })
  if (error) throw error
}

/** Grupo del extra en ese producto: los del mismo grupo se eligen entre sí. */
export async function grupoExtraEnProducto(
  sb: ClienteLily,
  extraId: string,
  productoId: string,
  grupo: string | null,
): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_extra_bebida_grupo', {
    p_extra_id: extraId,
    p_producto_id: productoId,
    p_grupo: grupo,
  })
  if (error) throw error
}

// ---------------------------- observaciones ----------------------------
// Los chips de "menos hielo" / "sin tomate" que el kiosko ofrece al
// personalizar. Vivían escritos en el código del kiosko: cambiar uno
// obligaba a desplegar. Ahora los administra la sucursal.

export interface Observacion {
  id: string
  texto: string
  orden: number
}

export interface ObservacionAdmin extends Observacion {
  cocina_id: string
  cocina: string
  activa: boolean
}

/** Las activas de una estación, para el kiosko. */
export async function listarObservaciones(sb: ClienteLily, cocinaSlug: string): Promise<Observacion[]> {
  const { data, error } = await (sb.rpc as unknown as RpcCatalogo)('fn_observaciones', {
    p_cocina_slug: cocinaSlug,
  })
  if (error) throw error
  return (data ?? []) as Observacion[]
}

/** Todas, incluidas las apagadas, para Admin. */
export async function listarObservacionesAdmin(sb: ClienteLily): Promise<ObservacionAdmin[]> {
  const { data, error } = await (sb.rpc as unknown as RpcCatalogo)('fn_observaciones_admin', {})
  if (error) throw error
  return (data ?? []) as ObservacionAdmin[]
}

export async function guardarObservacion(
  sb: ClienteLily,
  cocinaSlug: string,
  texto: string,
  orden = 100,
): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_observacion_guardar', {
    p_cocina_slug: cocinaSlug,
    p_texto: texto,
    p_orden: orden,
  })
  if (error) throw error
}

export async function activarObservacion(sb: ClienteLily, id: string, activa: boolean): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_observacion_activar', {
    p_id: id,
    p_activa: activa,
  })
  if (error) throw error
}

export async function borrarObservacion(sb: ClienteLily, id: string): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_observacion_borrar', { p_id: id })
  if (error) throw error
}

/**
 * Cambia la categoría de un producto Y la deja escrita en el JSON de costeo
 * (app_data), que es la fuente de verdad del catálogo. Sin eso, mover en
 * Admin y guardar después en costeo vivían en dos mundos. La sincronización
 * respeta la categoría del JSON en alta y actualización.
 */
export async function moverCategoriaProducto(
  sb: ClienteLily,
  productoId: string,
  categoriaId: string | null,
): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_producto_mover_categoria', {
    p_producto_id: productoId,
    p_categoria_id: categoriaId,
  })
  if (error) throw error
}

export async function quitarExtra(
  sb: ClienteLily,
  productoId: string,
  extraId: string,
): Promise<void> {
  const { error } = await (sb.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ error: unknown }>)('fn_quitar_extra', {
    p_producto_id: productoId,
    p_extra_id: extraId,
  })
  if (error) throw error
}

/**
 * Cómo se nombra un producto en la pantalla donde se ordena.
 *
 * Antes recortaba el prefijo «Scoop » de los productos del negocio del que se
 * replicó el sistema. En una panadería no hay scoops, y ese recorte podía
 * morder un nombre que legítimamente empezara así.
 *
 * La función se conserva —aunque hoy solo limpie espacios— porque la usan
 * todas las pantallas: es el único punto donde meter cualquier recorte futuro
 * sin ir app por app. Para partir «Sabor · Tamaño» está
 * `partirNombreDeVenta`.
 */
export function nombreParaOrdenar(nombre: string): string {
  return nombre.trim() || nombre
}

// --------------------- a que pantalla va cada categoria ---------------------

export interface CategoriaPantalla {
  id: string
  nombre: string
  /** Estacion a la que pertenece. Sigue puesta aunque no vaya a pantalla. */
  cocina_slug: string
  cocina: string
  va_a_pantalla: boolean
  productos_activos: number
}

export async function listarCategoriasPantalla(sb: ClienteLily): Promise<CategoriaPantalla[]> {
  const { data, error } = await (sb.rpc as unknown as RpcCatalogo)('fn_categorias_pantalla', {})
  if (error) throw error
  return (data ?? []) as CategoriaPantalla[]
}

/**
 * Cambia a que pantalla llega una categoria.
 * `cocinaSlug` null = no va a ninguna (se vende, pero nadie lo prepara).
 */
export async function guardarCategoriaPantalla(
  sb: ClienteLily,
  categoriaId: string,
  cocinaSlug: string | null,
): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_categoria_pantalla', {
    p_categoria_id: categoriaId,
    p_cocina_slug: cocinaSlug,
  })
  if (error) throw error
}

// ------------------- agrupar categorias para el menu -------------------

export interface CategoriaAgrupable {
  id: string
  nombre: string
  orden: number
}

export interface FamiliaCategorias<T extends CategoriaAgrupable> {
  nombre: string
  orden: number
  /** La categoría con el nombre de la familia, si existe como tal. */
  propia: T | null
  /** Sus subcategorías, con el nombre corto ("Navidad", no "Temporada - Navidad"). */
  subs: T[]
}

/**
 * Pliega las categorías en dos niveles para el menú.
 *
 * Agrupa las categorías en familias por su nombre: "Familia - Sub".
 *
 * La fila de filtros del kiosko no aguanta una categoría por botón cuando el
 * catálogo crece, así que las que comparten prefijo se juntan en un botón con
 * sus subcategorías dentro. Es una regla de NOMBRES, no una lista fija: sirve
 * igual para "Temporada - Navidad" que para lo que se le ocurra a gerencia,
 * sin tocar código.
 *
 * Una categoría sin guion se queda tal cual, con su propio botón, que es el
 * caso de "Menú del día", "Por encargo", "Café" y "Bebidas".
 */
export function agruparCategorias<T extends CategoriaAgrupable>(
  categorias: T[],
): FamiliaCategorias<T>[] {
  const grupos = new Map<string, FamiliaCategorias<T>>()

  for (const cat of categorias) {
    let familia = cat.nombre
    let sub: string | null = null

    const guion = cat.nombre.indexOf(' - ')
    if (guion > 0) {
      familia = cat.nombre.slice(0, guion)
      sub = cat.nombre.slice(guion + 3)
    }

    const actual = grupos.get(familia) ?? { nombre: familia, orden: cat.orden, propia: null, subs: [] }
    // La familia se ordena por el primero de los suyos: así no se va al
    // final por culpa de una subcategoría nueva con orden alto.
    actual.orden = Math.min(actual.orden, cat.orden)
    if (sub) actual.subs.push({ ...cat, nombre: sub })
    else actual.propia = cat
    grupos.set(familia, actual)
  }

  for (const g of grupos.values()) g.subs.sort((a, b) => a.orden - b.orden)
  return [...grupos.values()].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre))
}

// ---------------------- recarga remota de pantallas ------------------

/**
 * Suscripción al timbre de recargas: cuando gerencia pide "actualizar
 * pantallas" desde Admin, cada pantalla suscrita ejecuta `alRecibir`.
 * Devuelve la función para colgar el canal (React cleanup).
 *
 * `alRecibir` decide CÓMO recargar: las pantallas de solo-lectura
 * (barra, cocina, folios) recargan al instante; el kiosko espera a no
 * tener un pedido a medias para no tirarle el carrito a un cliente.
 */
export function escucharRecargas(
  sb: ClienteLily,
  /**
   * El nombre (o los nombres) a los que responde esta pantalla. Las tres
   * estaciones escuchan su nombre propio y «cocina», que desde el 14/12/26
   * quiere decir «producción, horno y empaque juntas».
   */
  pantalla: PantallaRecargable | PantallaRecargable[],
  alRecibir: () => void,
): () => void {
  const nombres = Array.isArray(pantalla) ? pantalla : [pantalla]
  const canal = sb
    .channel(`recargas-${nombres.join('-')}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'senales_pantallas' },
      (evento: { new?: { pantalla?: string; accion?: string } }) => {
        const fila = evento.new
        if (!fila || fila.accion !== 'recargar') return
        if (fila.pantalla === 'todas' || nombres.includes(fila.pantalla as PantallaRecargable)) alRecibir()
      },
    )
    .subscribe()
  return () => { void sb.removeChannel(canal) }
}

/** Las pantallas de la tienda que Admin puede mandar recargar. */
export type PantallaRecargable =
  | 'caja'
  | 'produccion'
  | 'horno'
  | 'empaque'
  | 'kiosko'
  | 'pantalla'
  | 'cocina'
  | 'barra'

export interface CambiosCatalogo {
  primera_vez: boolean
  hay_cambios: boolean
  /** Fecha de la última publicación; null si nunca se publicó. */
  desde: string | null
  altas: { nombre: string; precio: number; categoria: string | null }[]
  bajas: { nombre: string; categoria: string | null }[]
  renombres: { antes: string; ahora: string }[]
  precios: { nombre: string; antes: number; ahora: number }[]
  encendidos: string[]
  apagados: string[]
  combos: { nombre: string | null; antes: string | null; ahora: string | null }[]
}

/**
 * Qué va a cambiar en las pantallas si se publica ahora.
 *
 * Se compara contra la FOTO de la última publicación, no contra "hace un
 * rato": si alguien guardó el lunes y publica el jueves, tiene que ver los
 * tres días de cambios juntos.
 */
export async function cambiosDelCatalogo(sb: ClienteLily): Promise<CambiosCatalogo> {
  const { data, error } = await (sb.rpc as unknown as RpcCatalogo)('fn_catalogo_cambios', {})
  if (error) throw error
  return data as CambiosCatalogo
}

/** Cuántas cosas cambiaron, para el contador. */
export function contarCambios(c: CambiosCatalogo | null): number {
  if (!c) return 0
  if (c.primera_vez) return 1
  return (
    c.altas.length + c.bajas.length + c.renombres.length +
    c.precios.length + c.encendidos.length + c.apagados.length + c.combos.length
  )
}

/**
 * Admin: publicar el catálogo.
 *
 * Es lo mismo que hace Costeos con "Mostrar en el kiosko": guarda la foto
 * del catálogo y toca el timbre de todas las pantallas. Va por aquí y no
 * por `pedirRecargaPantallas('todas')` para que las dos puertas dejen la
 * misma marca — si Admin recargara sin guardar la foto, el contador de
 * Costeos seguiría diciendo "sin publicar: 3" para siempre, y un contador
 * que miente deja de leerse.
 *
 * No pide clave: quien está en Admin ya tiene sesión de gerencia.
 */
export async function publicarCatalogo(sb: ClienteLily): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_catalogo_publicar', {
    p_clave: null,
    p_quien: null,
  })
  if (error) throw error
}

/** Admin: recargar UNA pantalla que se quedó atorada. */
export async function pedirRecargaPantallas(
  sb: ClienteLily,
  pantalla: PantallaRecargable | 'todas',
): Promise<void> {
  const { error } = await (sb.rpc as unknown as RpcCatalogo)('fn_pantallas_recargar', {
    p_pantalla: pantalla,
  })
  if (error) throw error
}

/**
 * Parte el nombre de una hojaldra en sabor y medida.
 *
 * El catalogo de Lily nombra cada pieza `Sabor · Tamaño · N cuadros`
 * (asi es como viene del menu impreso y asi la sincroniza Costeos). En la
 * pantalla eso se lee mal: los tres pedazos compiten y el sabor, que es lo
 * unico que el cliente busca, queda enterrado en una linea de tres renglones.
 *
 * Aqui se separan para poder titular con el sabor y poner la medida como
 * etiqueta. Si el nombre no trae ' · ' (un cafe, un refresco) regresa el
 * nombre entero como sabor y la medida vacia: nada que mostrar, nada que
 * romper.
 */
export function partirNombreDeVenta(nombre: string): { sabor: string; medida: string } {
  const limpio = nombreParaOrdenar(nombre)
  const partes = limpio.split('·').map((p) => p.trim()).filter(Boolean)
  if (partes.length < 2) return { sabor: limpio, medida: '' }
  return { sabor: partes[0], medida: partes.slice(1).join(' · ') }
}

// --------------------- el interruptor de cada menu ---------------------

export interface MenuDelDia {
  id: string
  nombre: string
  orden: number
  activa: boolean
  cocina: string
  /** Piezas a la venta dentro del menu (productos activos, sin extras). */
  productos: number
  /** Piezas vendidas hoy de ese menu: para saber si vale la pena tenerlo abierto. */
  vendidos_hoy: number
  importe_hoy: number
}

/**
 * Los menus tal como se prenden y apagan desde Admin.
 *
 * A diferencia de `listarCategorias`, este SI trae las apagadas: si no, un
 * menu cerrado desapareceria de la pantalla desde la que hay que volver a
 * abrirlo, y quedaria cerrado para siempre.
 *
 * Las cuentas del dia van en la misma consulta porque la decision ("¿dejo
 * abierto Por encargo?") se toma mirando las dos cosas juntas.
 */
export async function listarMenusDelDia(sb: ClienteLily): Promise<MenuDelDia[]> {
  const { data, error } = await sb.rpc('fn_menus_del_dia')
  if (error) throw error
  return (data ?? []) as MenuDelDia[]
}

/** Abre o cierra un menu completo. Sobrevive al siguiente guardado de Costeos. */
export async function cambiarMenuActivo(
  sb: ClienteLily,
  categoriaId: string,
  activa: boolean,
): Promise<void> {
  const { error } = await sb.from('categorias').update({ activa }).eq('id', categoriaId)
  if (error) throw error
}

/** Un producto de un menú, para prenderlo o guardarlo para después. */
export interface ProductoDeMenu {
  id: string
  nombre: string
  precio: number
  imagen_url: string | null
  activo: boolean
  /** Guardado para después: existe, con su precio, pero hoy no se vende. */
  pausado: boolean
}

/**
 * Las piezas de un menú, con su pausa.
 *
 * Trae también las apagadas —eso es el punto— porque lo que se quiere ver
 * aquí es justamente lo que está guardado esperando su temporada.
 */
export async function listarProductosDeMenu(
  sb: ClienteLily,
  categoriaId: string,
): Promise<ProductoDeMenu[]> {
  const { data, error } = await sb
    .from('productos')
    .select('id, nombre, precio, imagen_url, activo, pausado')
    .eq('categoria_id', categoriaId)
    .eq('es_extra', false)
    .order('nombre')
  if (error) throw error
  return ((data ?? []) as ProductoDeMenu[]).map((p) => ({
    ...p,
    precio: Number(p.precio),
    pausado: Boolean(p.pausado),
  }))
}

/**
 * Guarda un producto para después, sin perderle el precio ni la receta.
 *
 * Es lo que permite cambiar de temporada dentro de un mismo menú: en enero se
 * pausa el Pan de Muerto y se despausa la Rosca de Reyes, sin volver a
 * teclear ocho precios en Costeos ni dejar las dos cosas a la venta a la vez.
 *
 * Apagar un producto a mano **no servía**: el siguiente guardado de Costeos lo
 * revive, porque `fn_sync_app_data` recalcula `activo = precio > 0`. Por eso
 * la pausa es una bandera aparte, y ese guardado la respeta.
 */
export async function pausarProducto(
  sb: ClienteLily,
  productoId: string,
  pausado: boolean,
): Promise<void> {
  const { error } = await sb.rpc('fn_producto_pausar', {
    p_producto_id: productoId,
    p_pausado: pausado,
  })
  if (error) throw error
}

// ------------------- lo que hay hoy -------------------
//
// El inventario se lleva en CUADROS por SABOR, no en paquetes por producto:
// el pan sale en moldes de 48 y de ahi se cortan los paquetes conforme se
// venden. Por eso hay dos vistas de lo mismo:
//
//   ExistenciaPorSabor  -> "¿cuanta guayaba me queda?"     (el horno)
//   PaqueteDelDia       -> "¿cuantas chicas puedo vender?" (la caja)

/**
 * Lo que queda de un sabor, con los dos moldes llevados por separado.
 *
 * **Los 48 y los 24 nunca se convierten unos en otros.** Diez moldes de 24
 * son diez de 24, no cinco de 48: antes el inventario guardaba solo cuadros y
 * los dividía entre un molde global, así que el de 24 desaparecía de la vista
 * justo cuando hacía falta saber que estaba ahí.
 *
 * Los cuatro números de siempre (`cuadros_*`) siguen siendo el total de los
 * dos moldes juntos: sirven para "¿cuánto pan hay?". Para "¿qué puedo cortar
 * de esto?" se usan `libres_48` y `libres_24`.
 */
export interface ExistenciaPorMolde {
  sabor: string
  imagen_url: string | null
  categoria: string
  cuadros_horneados: number
  cuadros_mermados: number
  cuadros_vendidos: number
  cuadros_apartados: number
  /** Los dos moldes sumados: horneado − merma − vendido − apartado. */
  cuadros_libres: number
  horneados_48: number
  horneados_24: number
  /** Cuadros libres que salieron de moldes de 48. Puede ir negativo: eso es que se vendió pan que no se horneó. */
  libres_48: number
  /** Idem, de moldes de 24. */
  libres_24: number
}

export interface ProductoDelDia {
  producto_id: string
  nombre: string
  sabor: string | null
  categoria: string
  cuadros: number | null
  piezas: number | null
  precio: number
  imagen_url: string | null
  /** Cuadros libres del SABOR, o `null` si este producto no se lleva en cuadros. */
  cuadros_libres: number | null
  /**
   * Cuántos alcanzan hoy, o `null` cuando **se hornea al pedido** (las roscas,
   * las trenzas, la Hojaldra de Corazón, los panes, los bocadillos).
   *
   * `null` no es cero: cero significa "se acabó" y null "no se lleva
   * existencia de esto". Confundirlos esconde del mostrador justo lo que
   * siempre se puede ofrecer.
   */
  paquetes_posibles: number | null
  vendidos: number
}

/** Cuadros por sabor y por molde: la unidad real del inventario. */
export async function listarExistenciasPorMolde(
  sb: ClienteLily,
  fecha?: string,
): Promise<ExistenciaPorMolde[]> {
  const { data, error } = await sb.rpc('fn_existencias_por_molde', { p_fecha: fecha ?? undefined })
  if (error) throw error
  return (data ?? []) as ExistenciaPorMolde[]
}

/**
 * Todo lo que hoy se puede vender, y cuánto alcanza de cada cosa.
 *
 * Dos cosas que hay que tener claras al leerlo:
 *
 * - Los tamaños que se cortan de un mismo molde **no son existencias
 *   separadas**: de 192 cuadros salen 15 paquetes de 12 **o** 7 de 24, y
 *   vender uno baja los otros. Lo que sí son separados son los MOLDES: una
 *   Grande de 48 solo sale de un molde de 48.
 * - Lo que se hornea al pedido trae `paquetes_posibles` en `null`, no en
 *   cero.
 */
export async function listarProductosDelDia(
  sb: ClienteLily,
  fecha?: string,
): Promise<ProductoDelDia[]> {
  const { data, error } = await sb.rpc('fn_catalogo_del_dia', { p_fecha: fecha ?? undefined })
  if (error) throw error
  return (data ?? []) as ProductoDelDia[]
}

/**
 * Apunta cuadros a mano: lo que salió sin orden, o una merma.
 *
 * **El molde es obligatorio**, y esa es toda la gracia: sin él los cuadros
 * vuelven a ser una bolsa sola y diez moldes de 24 se leen como cinco de 48.
 *
 * La merma siempre resta aunque se capture en positivo; el servidor le pone
 * el signo. Regresa cuántos cuadros quedan libres de ESE molde.
 */
export async function registrarHorneada(
  sb: ClienteLily,
  sabor: string,
  cuadros: number,
  molde: Molde,
  motivo: 'horneado' | 'merma' | 'ajuste' = 'horneado',
  nota?: string,
): Promise<number> {
  const { data, error } = await sb.rpc('fn_horneada_de_molde', {
    p_sabor: sabor,
    p_cuadros: cuadros,
    p_molde: molde,
    p_motivo: motivo,
    p_nota: nota ?? undefined,
  })
  if (error) throw error
  return Number(data ?? 0)
}
