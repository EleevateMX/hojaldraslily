import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  listarEncargos,
  historialDeEncargos,
  encargosPorDia,
  loQueHayQueEmpacar,
  diasHasta,
  crearEncargo,
  editarEncargo,
  ordenModificableDeEncargo,
  cobrarEncargo,
  folioDeOrden,
  registrarAnticipo,
  marcarEncargoDeViaje,
  marcarEncargoEntregado,
  clientePorTelefono,
  eliminarEncargo,
  marcarEncargoNoVino,
  reactivarEncargo,
  etiquetaEstadoEncargo,
  listarProductosDelDia,
  listarProductosParaVenta,
  listarOrdenesConTiempo,
  suscribirProduccion,
  faltaPara,
  horaDeSalida,
  partirNombreDeVenta,
  horaEn12h,
  type Encargo,
  type ProductoDelDia,
  type OrdenConTiempo,
  type MetodoAnticipo,
} from '@lily/supabase'
import { SelectorDeHora, type TicketData } from '@lily/ui'
import { obtenerTerminal, type VoucherTerminal } from '@lily/payments'
import { usePosStore } from '@/store/posStore'
import { mxn, mensajeDeError, urlDeFoto, medidaDeVenta } from '@lily/utils'
import { sb } from '@/lib/sb'
import { sacarTicket } from '@/lib/ticket'
import { ModalAnticipo } from '@/components/pos/ModalAnticipo'
import { ModalAutorizacion } from '@/components/pos/ModalAutorizacion'
import { Lupa } from '@/components/pos/IconosUI'

/**
 * Encargos, desde la caja.
 *
 * Es el otro rubro de la caja, aparte de lo que se cobra de mostrador: alguien
 * llega o llama y aparta piezas para después.
 *
 * La regla que manda aquí: **apartar no es vender**. Las piezas que se apartan
 * se separan en almacén —dejan de estar libres para el mostrador— pero
 * **siguen en el inventario hasta que se pagan**. Cobrar es lo único que
 * descuenta, y cobra por el mismo camino que una venta normal, así que cae en
 * el corte del turno.
 */

// Botones grandes: la caja de encargos la usa gente de 50+ en una pantalla de
// 22", así que todo va un escalón más grande de lo normal para que se lea y se
// toque sin esfuerzo.
const btn =
  'font-mono text-sm uppercase tracking-wide px-5 py-2.5 rounded-full transition-colors'

/** Minúsculas y sin acentos, para que «maria» encuentre a «María». */
const quitarAcentos = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/**
 * Un encargo, igual en la cola de pendientes y en el historial.
 *
 * Los botones llegan por `acciones` en vez de estar aquí dentro: lo que se
 * puede hacer con un encargo cambia según dónde se mire —cobrarlo si está
 * apartado, nada más leerlo si ya se entregó— pero lo que DICE es lo mismo, y
 * escrito dos veces se separa en cuanto alguien toque una de las dos.
 */
export function Tarjeta({
  e,
  acciones,
  conFecha = false,
}: {
  e: Encargo
  acciones: React.ReactNode
  /**
   * ¿Escribir la fecha completa en la tarjeta?
   *
   * En la cola de pendientes **no**: ya la dice el separador del día, y
   * repetirla en cada tarjeta es ruido. En el historial **sí**, porque ahí no
   * hay separador y la fecha es justo lo que se viene a buscar.
   */
  conFecha?: boolean
}) {
  const vencido = e.fecha_entrega != null && diasHasta(e.fecha_entrega) < 0
  return (
    <div
      key={e.id}
      className={[
        'rounded-sa border p-5 bg-white',
        vencido ? 'border-sa-green-deep/40' : 'border-sa-green-ink/10',
      ].join(' ')}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-2xl text-sa-green-ink leading-tight">
            {e.cliente}
          </p>
          <p className="font-mono text-sm uppercase tracking-wide text-sa-green-ink/55 mt-1">
            {/* El folio se asigna AL COBRAR, no al apartar: un encargo que se
                cancela nunca se come un folio. Hasta entonces dice «Pendiente»
                en vez de un «#null» que no significa nada. */}
            {e.folio != null ? `#${e.folio}` : 'Folio pendiente'}
            {e.telefono ? ` · ${e.telefono}` : ''}
          </p>
          {/* Lo que Empaque le contesta a la caja: si ya esta en
              su caja o todavia no. Sin esto, la cajera tiene que
              ir a preguntar cada vez que alguien llega. */}
          {e.empacado_at && (
            <p className="font-mono text-xs uppercase tracking-wide text-sa-green-ink bg-sa-mint/25 rounded-full px-2.5 py-1 inline-block mt-1.5">
              Empacado{e.empacado_por ? ` · ${e.empacado_por}` : ''}
            </p>
          )}
        </div>
        <p
          className={[
            'font-display text-xl shrink-0',
            vencido ? 'text-sa-strawberry' : 'text-sa-green-ink/70',
          ].join(' ')}
        >
          {conFecha
            ? e.fecha_entrega
              ? new Date(e.fecha_entrega + 'T12:00:00').toLocaleDateString('es-MX', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                })
              : 'Sin fecha'
            : null}
          {conFecha && e.hora_entrega ? ' · ' : ''}
          {horaEn12h(e.hora_entrega) || (conFecha ? '' : 'sin hora')}
        </p>
      </div>

      <div className="mt-3 space-y-1.5">
        {e.items.map((i) => {
          const { sabor, medida } = partirNombreDeVenta(i.producto)
          return (
            <p key={i.id} className="font-body text-lg text-sa-green-ink leading-snug">
              <span className="font-display text-xl">{i.cantidad}</span>{' '}
              {sabor}
              {medida && <span className="text-sa-green-ink/55"> · {medida}</span>}
            </p>
          )
        })}
      </div>

      {e.nota && (
        <p className="font-body text-base text-sa-green-ink/70 mt-2.5 bg-sa-cream-soft rounded-sa px-3 py-2">
          {e.nota}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 mt-4 pt-4 border-t border-sa-green-ink/8">
        <div>
          <p className="font-display text-3xl text-sa-green leading-none">
            {mxn(e.total)}
          </p>
          {/* Pagado NO es entregado. El encargo ya se cobró y el pan sigue
              aquí, así que esta tarjeta todavía es trabajo: si solo dijera
              «Pagado», quien la lee la da por cerrada y el cliente llega por
              algo que nadie apartó. Por eso la línea dice las dos cosas. */}
          {e.estado === 'pagado' ? (
            <p className="font-body text-sm text-sa-green-deep font-semibold mt-1">
              Pagado · pendiente de entrega
            </p>
          ) : e.anticipo > 0 ? (
            // Abonó una parte: lo que importa es cuánto FALTA para poder darle
            // la nota, no lo que ya dejó.
            <p className="font-body text-sm text-sa-green-ink/70 mt-1">
              Dejó {mxn(e.anticipo)} de anticipo · faltan {mxn(e.total - e.anticipo)}
            </p>
          ) : (
            // Sin abono: pendiente de pago. Dejarlo en blanco hacía que un
            // encargo sin pagar se viera igual que uno listo.
            <p className="font-body text-sm text-sa-green-ink/55 mt-1">
              Pendiente de pago
            </p>
          )}
          {/* Quién lo eliminó: en el Historial, un cancelado por «Eliminar»
              dice de quién fue la mano. Es lo que pidió la casa para poder
              preguntar después. */}
          {e.eliminado_por && (
            <p className="font-mono text-xs uppercase tracking-wide text-sa-green-deep mt-1">
              Eliminado por {e.eliminado_por}
            </p>
          )}
        </div>
        {/* Envuelve en vez de desbordarse: en una tableta caben Cancelar,
            Editar, Anticipo y Cobrar, y si no caben en una fila bajan a la
            siguiente en lugar de empujar «Editar» fuera de la tarjeta. */}
        <div className="flex flex-wrap items-center justify-end gap-1.5">{acciones}</div>
      </div>
    </div>
  )
}

export function Encargos() {
  const navigate = useNavigate()
  const [encargos, setEncargos] = useState<Encargo[]>([])
  /**
   * Pendientes o historial.
   *
   * Hasta hoy un encargo recogido desaparecía de la pantalla, y cuando el
   * cliente volvía con un reclamo no había dónde mirarlo. El historial se pide
   * aparte y solo al abrirlo: son cien tarjetas que nadie necesita mientras
   * atiende el mostrador.
   */
  const [vista, setVista] = useState<'pendientes' | 'historial'>('pendientes')
  const [historial, setHistorial] = useState<Encargo[] | null>(null)
  const [cargandoHistorial, setCargandoHistorial] = useState(false)
  const [existencias, setExistencias] = useState<ProductoDelDia[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  // Respaldo: cuando un encargo no se puede pasar al carrito porque alguno de
  // sus renglones ya no está en el menú, se cobra aquí mismo (efectivo o
  // terminal) y la nota sale por el navegador. Guarda a cuál encargo aplica.
  const [cobroDirecto, setCobroDirecto] = useState<string | null>(null)
  // El encargo al que se le está recibiendo un anticipo (abre el modal que
  // pregunta cuánto y con qué método). Null = cerrado.
  const [anticipoPara, setAnticipoPara] = useState<Encargo | null>(null)

  // El importe que está cobrándose en la pinpad (overlay «Cobra en la
  // terminal»). Null = no hay cobro en curso. Es para el anticipo con tarjeta.
  const [enTerminal, setEnTerminal] = useState<number | null>(null)

  // El encargo pagado que se va a MODIFICAR (cambiar lo que lleva): pide el PIN
  // de gerencia y manda a la caja en modo «Modificando», reusando el camino de
  // modificar una venta. Null = cerrado.
  const [modificando, setModificando] = useState<Encargo | null>(null)

  // El encargo que se va a «Cobrar y entregar» de un jalón: al tocar el botón
  // se despliegan Efectivo / Terminal, y al elegir se cobra, sale la nota y se
  // marca entregado (pasa al historial). Guarda a cuál encargo aplica.
  const [entregarRapido, setEntregarRapido] = useState<string | null>(null)

  // El encargo PAGADO que se va a eliminar: devolver pide PIN de gerencia, así
  // que abre el modal de autorización. Null = cerrado. (Uno sin pagar se
  // elimina directo, sin PIN.)
  const [eliminarPagado, setEliminarPagado] = useState<Encargo | null>(null)

  // Formulario de apartar / editar. `editando` guarda el id del encargo que se
  // está editando (null = se está apartando uno nuevo): el mismo formulario
  // sirve para las dos cosas.
  const [nuevo, setNuevo] = useState(false)
  const [editando, setEditando] = useState<string | null>(null)
  // El estado del encargo que se edita. Un 'pagado' solo deja cambiar los DATOS
  // (nombre, hora, nota); lo que lleva queda bloqueado —cambiarlo es modificar
  // la venta, que vive en el Historial de la caja—.
  const [editandoEstado, setEditandoEstado] = useState<Encargo['estado'] | null>(null)
  // Lo que lleva el encargo que se edita, para enseñarlo en solo lectura cuando
  // ya está pagado (no se puede cambiar aquí, pero sí verlo).
  const [cliente, setCliente] = useState('')
  const [telefono, setTelefono] = useState('')
  const [paraViaje, setParaViaje] = useState(false)
  const [conocido, setConocido] = useState<string | null>(null)
  const [fecha, setFecha] = useState('')
  const [hora, setHora] = useState('')
  const [nota, setNota] = useState('')
  const [piezas, setPiezas] = useState<Record<string, number>>({})
  const [busca, setBusca] = useState('')
  const [guardando, setGuardando] = useState(false)

  // Buscador de la LISTA de encargos (pendientes e historial): escribir un
  // nombre (o un teléfono) para hallar a alguien rápido al cobrar, separar o
  // agregar. Distinto de `busca`, que filtra el catálogo del formulario.
  const [buscaEncargo, setBuscaEncargo] = useState('')

  // Mandar a producir ya NO vive aqui: vive en el panel de Produccion de la
  // caja, junto a lo que hay en el horno y a lo que queda. Tenerlo en dos
  // lugares era pedirle a quien atiende que recordara en cual de los dos
  // estaba -- y esta pantalla es de ENCARGOS.
  const [horno, setHorno] = useState<OrdenConTiempo[]>([])

  const agregarItem = usePosStore((x) => x.agregarItem)
  const setEncargoEnCarrito = usePosStore((x) => x.setEncargo)
  const limpiarOrden = usePosStore((x) => x.limpiarOrden)
  const itemsEnCarrito = usePosStore((x) => x.items)
  const empleado = usePosStore((x) => x.empleado)
  // Contexto de caja para cobrar un encargo con tarjeta POR LA PINPAD (igual
  // que el carrito): el servidor crea la orden al aprobar y necesita saber de
  // qué sucursal/almacén/corte sale.
  const almacen = usePosStore((x) => x.almacen)
  const corte = usePosStore((x) => x.corte)
  const setNombreCliente = usePosStore((x) => x.setNombreCliente)
  const setModificacion = usePosStore((x) => x.setModificacion)

  const base = import.meta.env.BASE_URL

  // El scroll no lo tiene la ventana, lo tiene este div: por eso al abrir el
  // formulario de edición hay que subir ESTE, no `window`, o el formulario se
  // abre arriba y la pantalla no se mueve (parecía que «Editar» no hacía nada).
  const scrollRef = useRef<HTMLDivElement>(null)

  const cargar = useCallback(async (conSpinner = true) => {
    if (conSpinner) setCargando(true)
    try {
      // Las existencias por sabor se dejaron de pedir aqui: eran para
      // "mandar a producir", que ahora vive en el panel de Produccion de la
      // caja. Una consulta menos en una pantalla que se relee sola.
      const [e, x] = await Promise.all([listarEncargos(sb), listarProductosDelDia(sb)])
      setEncargos(e)
      setExistencias(x)
      setError(null)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void cargar()
    void listarOrdenesConTiempo(sb).then(setHorno).catch(() => {})
  }, [cargar])

  // En vivo: cuando Empaque marca un encargo como empacado (o cambia la
  // producción), la caja lo refleja sola —la pastilla «Empacado» aparece sin
  // reabrir la pestaña—. Es el mismo canal que usan las pantallas de estación.
  // El poll de respaldo cubre los segundos en que el canal se cae y reconecta
  // en silencio (CLAUDE.md §2.10).
  useEffect(() => {
    const refrescar = () => {
      void cargar(false)
      void listarOrdenesConTiempo(sb).then(setHorno).catch(() => {})
    }
    const off = suscribirProduccion(sb, refrescar)
    const t = setInterval(refrescar, 15000)
    return () => {
      off()
      clearInterval(t)
    }
  }, [cargar])

  useEffect(() => {
    // Se recarga CADA VEZ que se abre la pestaña, no una sola vez. Antes el
    // guardia `historial !== null` lo cargaba al primer toque y nunca mas: un
    // encargo entregado despues de eso no aparecia hasta recargar la pagina
    // entera —era justo el reclamo de la casa, «no se iba al historial»—. Las
    // acciones que cierran un encargo (entregar, cancelar, no vino) invalidan
    // la lista poniendola en null, asi que al volver a la pestaña se vuelve a
    // pedir fresca. `historial` NO va en las dependencias: con el, el setState
    // de la respuesta re-dispararia el efecto en bucle.
    if (vista !== 'historial') return
    setCargandoHistorial(true)
    historialDeEncargos(sb)
      .then(setHistorial)
      .catch((e) => setError(mensajeDeError(e)))
      .finally(() => setCargandoHistorial(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vista])

  // El buscador: hallar a alguien por nombre (sin que estorben los acentos) o
  // por teléfono. Vacío = todo. `encargosVista` es lo que se pinta; `porDia` y
  // el historial salen de ahí, así que el agrupado por día se respeta.
  const coincide = (e: Encargo, q: string) => {
    if (quitarAcentos(e.cliente).includes(q)) return true
    // El teléfono solo cuenta si la búsqueda trae dígitos: si no, `includes('')`
    // sería siempre verdadero y la búsqueda de nombre no filtraría nada.
    const soloDig = q.replace(/\D/g, '')
    return soloDig !== '' && (e.telefono ?? '').replace(/\D/g, '').includes(soloDig)
  }
  const encargosVista = useMemo(() => {
    const q = quitarAcentos(buscaEncargo.trim())
    return q ? encargos.filter((e) => coincide(e, q)) : encargos
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encargos, buscaEncargo])
  const historialVista = useMemo(() => {
    const h = historial ?? []
    const q = quitarAcentos(buscaEncargo.trim())
    return q ? h.filter((e) => coincide(e, q)) : h
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historial, buscaEncargo])

  // Partidos por día de entrega, que es como los lee el mostrador: una lista
  // corrida de treinta tarjetas no deja ver de cuáles hay que preocuparse hoy.
  const porDia = useMemo(() => encargosPorDia(encargosVista), [encargosVista])

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase()
    if (!q) return existencias
    return existencias.filter((f) => f.nombre.toLowerCase().includes(q))
  }, [existencias, busca])

  const cuantas = Object.values(piezas).reduce((s, n) => s + n, 0)
  const totalNuevo = existencias.reduce(
    (s, f) => s + (piezas[f.producto_id] ?? 0) * Number(f.precio),
    0,
  )
  // Editando un encargo YA PAGADO: solo datos (nombre, hora, nota); lo que
  // lleva va bloqueado.
  const esEdicionPagada = editandoEstado === 'pagado'

  /**
   * **Cobrar el encargo**: se pasa al carrito de la caja, ya precargado.
   *
   * Cobrar un encargo es cerrar una visita, igual que una venta de mostrador:
   * por eso se hace en el carrito y no aquí. Así el cajero elige cómo paga
   * (efectivo, terminal o mixto), puede **agregar lo que se lleve de más** —es
   * lo que pasa todos los días: vienen por su encargo y de paso unas
   * galletas—, y la **nota sale sola al cubrir el total**. Si todavía no cubre
   * (solo deja un abono), para eso está «Anticipo», que no da nota.
   *
   * Si el carrito ya traía algo, se pregunta antes de tirarlo: lo que está
   * armado es el ticket de otro cliente.
   */
  async function llevarAlCarrito(e: Encargo) {
    if (
      itemsEnCarrito.length > 0 &&
      !window.confirm('El ticket de la caja ya trae cosas. ¿Se tiran para cobrar este encargo?')
    ) {
      return
    }
    setOcupado(e.id)
    try {
      // El catálogo de venta completo, porque el carrito necesita el producto
      // entero (su categoría, su estación, su precio) y lo que esta pantalla
      // trae es el resumen del día. Se pide aquí y no al cargar la pantalla:
      // casi ningún encargo se lleva al carrito, y es una consulta pesada.
      const catalogo = await listarProductosParaVenta(sb)
      const porId = new Map(catalogo.map((p) => [p.id, p]))
      const faltantes = e.items.filter((i) => !porId.has(i.producto_id))
      if (faltantes.length > 0) {
        // Alguno de sus renglones ya no está en el menú (se pausó o se quitó),
        // así que no se puede armar en el carrito. No se deja varada a la
        // cajera: se ofrece el cobro directo aquí mismo, que no necesita el
        // catálogo (el precio ya está congelado en el encargo).
        setCobroDirecto(e.id)
        setError(
          `Este encargo tiene renglones que ya no están en el menú (` +
            faltantes.map((f) => f.producto).join(', ') +
            `), así que no se puede pasar al carrito. Cóbralo directo aquí abajo.`,
        )
        return
      }
      limpiarOrden()
      for (const i of e.items) agregarItem(porId.get(i.producto_id)!, null, i.cantidad)
      setEncargoEnCarrito({
        id: e.id,
        folio: e.folio,
        cliente: e.cliente,
        anticipo: e.anticipo,
      })
      navigate('/')
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(null)
    }
  }

  /**
   * Arma la nota (TicketData) de un encargo cobrado.
   *
   * Son DOS folios distintos y no hay que confundirlos (fue el reclamo de la
   * casa: «los folios salen distintos» con «Cobrar y entregar»):
   *   - `folioVenta` es el folio de la ORDEN —el que entra al corte y con el que
   *     se concilia la venta—, y va en «FOLIO #».
   *   - `folioEncargo` es el folio propio del ENCARGO (su propia secuencia), que
   *     identifica el apartado; va entre paréntesis como «(encargo #N)».
   * Antes esta función recibía UN solo número y lo ponía en los dos lados, así
   * que «Cobrar y entregar» sacaba el folio del encargo (212) como folio de la
   * venta, cuando la orden era otra (2572): no cuadraba con el corte. El camino
   * del carrito ya los separaba; esto lo alinea.
   *
   * Si la terminal cobró, su voucher va PEGADO en la nota (la casa lo fijó así).
   */
  function notaDeEncargo(
    e: Encargo,
    folioVenta: number | string,
    folioEncargo: number | null,
    metodo: 'efectivo' | 'tarjeta',
    voucher: VoucherTerminal | null = null,
  ): TicketData {
    return {
      folio: folioVenta,
      fecha: new Date(),
      cajero: empleado?.nombre,
      canal: 'Caja',
      items: e.items.map((i) => ({
        cantidad: i.cantidad,
        nombre: i.producto,
        precioUnitario: i.precio_unitario,
      })),
      anticipo: e.anticipo || undefined,
      clienteNombre:
        folioEncargo != null ? `${e.cliente} (encargo #${folioEncargo})` : e.cliente,
      metodoPago: metodo === 'efectivo' ? 'Efectivo' : 'Terminal 1',
      tarjeta: voucher ?? undefined,
    }
  }

  /**
   * Lee, DESPUÉS de cobrar, los dos folios de la nota: el de la venta (orden) y
   * el del encargo. El del encargo se asigna al cobrar, así que el `e` en
   * memoria (apartado) lo trae en null; por eso se relee de la base.
   */
  async function foliosParaNota(
    e: Encargo,
    ordenIdConocido?: string | null,
  ): Promise<{ folioVenta: number | string; folioEncargo: number | null; ordenId: string | null }> {
    const { data: row } = await sb
      .from('encargos')
      .select('folio, orden_id')
      .eq('id', e.id)
      .single()
    const folioEncargo = (row?.folio as number | null) ?? e.folio ?? null
    const ordenId = ordenIdConocido ?? (row?.orden_id as string | null) ?? null
    const folioVenta = ordenId ? await folioDeOrden(sb, ordenId) : null
    return { folioVenta: folioVenta ?? '—', folioEncargo, ordenId }
  }

  /**
   * Cobra el SALDO del encargo (efectivo, o tarjeta por registro manual) con
   * `fn_encargo_cobrar`, y saca la nota por la cola de la térmica. Devuelve el
   * saldo cobrado. Para tarjeta POR LA PINPAD se usa `cobrarEncargoTarjeta`.
   */
  async function cobrarYSacarNota(e: Encargo, metodo: 'efectivo' | 'tarjeta'): Promise<number> {
    const saldo = await cobrarEncargo(sb, e.id, metodo)
    // `fn_encargo_cobrar` dejó el encargo `pagado` con su `orden_id` y `folio`.
    // Se releen los DOS folios (venta y encargo) y el `orden_id` para sacar el
    // ticket POR LA MISMA VÍA que cualquier venta —la cola de la térmica—, un
    // solo trabajo confirmado en Admin. El «FOLIO #» del ticket es el de la
    // VENTA (orden), no el del encargo: así cuadra con el corte.
    const { folioVenta, folioEncargo, ordenId } = await foliosParaNota(e)
    await sacarTicket(ordenId, notaDeEncargo(e, folioVenta, folioEncargo, metodo))
    return saldo
  }

  /**
   * Cobra el encargo con TARJETA mandando el importe a la PINPAD de Banorte
   * (agente DLL, por cola), igual que el carrito. El SERVIDOR decide el importe
   * y, al aprobar, crea la orden y registra la venta; aquí solo se muestra el
   * overlay «Cobra en la terminal» y se espera. Devuelve:
   *  - `pinpad`    → aprobó: orden, folio y voucher para la nota.
   *  - `manual`    → la terminal no está conectada: hay que cobrar a mano y
   *                  registrar como tarjeta (el respaldo de siempre).
   *  - `rechazado` → la tarjeta no pasó / sin respuesta: no se registró nada.
   */
  async function cobrarEncargoTarjeta(
    e: Encargo,
  ): Promise<
    | { via: 'pinpad'; ordenId: string | null; folio: number | null; voucher: VoucherTerminal | null }
    | { via: 'manual' }
    | { via: 'rechazado'; mensaje: string }
  > {
    // Sin contexto de caja (almacén/corte) no se puede armar el cobro de
    // terminal: se cae al cobro manual, que no lo necesita.
    if (!almacen || !corte) return { via: 'manual' }
    const saldo = Math.max(0, (e.total ?? 0) - (e.anticipo ?? 0))
    setEnTerminal(saldo)
    let r
    try {
      r = await obtenerTerminal(sb).cobrar({
        encargo: {
          encargo_id: e.id,
          sucursal_id: almacen.sucursal_id,
          almacen_id: almacen.id,
          canal: 'pos',
          corte_id: corte.id,
          tarjeta: saldo,
          items: e.items.map((i) => ({ producto_id: i.producto_id, cantidad: i.cantidad })),
        },
        idempotencyKey: crypto.randomUUID(),
        empleadoId: empleado?.id ?? null,
      })
    } finally {
      setEnTerminal(null)
    }
    if (r.ok) return { via: 'pinpad', ordenId: r.ordenId || null, folio: r.folio, voucher: r.voucher }
    if (r.estado === 'no_configurado') return { via: 'manual' }
    return { via: 'rechazado', mensaje: r.mensaje }
  }

  /**
   * Cobro directo del encargo, SIN pasar por el carrito.
   *
   * Es el respaldo para cuando el carrito no se puede armar (un renglón salió
   * del menú). Cobra el saldo y saca la nota, dejándolo «pagado · pendiente de
   * entrega».
   */
  async function cobrarDirecto(e: Encargo, metodo: 'efectivo' | 'tarjeta') {
    setOcupado(e.id)
    try {
      if (metodo === 'tarjeta') {
        // TARJETA → la pinpad. El servidor cobra y registra al aprobar.
        const r = await cobrarEncargoTarjeta(e)
        if (r.via === 'rechazado') {
          setError(r.mensaje)
          return
        }
        if (r.via === 'pinpad') {
          // r.folio YA es el folio de la venta (orden); el del encargo se relee.
          const { folioEncargo } = await foliosParaNota(e, r.ordenId)
          await sacarTicket(r.ordenId, notaDeEncargo(e, r.folio ?? '—', folioEncargo, 'tarjeta', r.voucher))
          setCobroDirecto(null)
          setError(null)
          setAviso(`Cobrado con terminal a ${e.cliente}. Entró al corte del turno.`)
          await cargar(false)
          return
        }
        // La terminal no está conectada: se cobra a mano y se registra.
        const saldoM = await cobrarYSacarNota(e, 'tarjeta')
        setCobroDirecto(null)
        setError(null)
        setAviso(`La terminal no está conectada: cobra ${mxn(saldoM)} en la pinpad a mano. Quedó registrado.`)
        await cargar(false)
        return
      }
      const saldo = await cobrarYSacarNota(e, 'efectivo')
      setCobroDirecto(null)
      setError(null)
      setAviso(
        e.anticipo > 0
          ? `Cobrado ${mxn(saldo)} de ${e.cliente} (ya había dejado ${mxn(e.anticipo)}). Entró al corte del turno.`
          : `Cobrado ${mxn(saldo)} de ${e.cliente}. Ya entró al corte del turno.`,
      )
      await cargar(false)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(null)
    }
  }

  /**
   * «Cobrar y entregar» de un jalón: el cliente paga y se lleva su encargo en el
   * mismo acto. Cobra (efectivo o terminal), saca la nota y lo marca entregado,
   * así pasa directo al historial sin el paso aparte de «Entregar». Es para el
   * mostrador, donde pagar y recoger es un solo momento.
   */
  async function cobrarYEntregar(e: Encargo, metodo: 'efectivo' | 'tarjeta') {
    setOcupado(e.id)
    try {
      if (metodo === 'tarjeta') {
        // TARJETA → la PINPAD de Banorte (no se cobra a mano ni se marca pagado
        // sin cargar la tarjeta). El servidor crea la orden y registra la venta
        // al aprobar; luego se entrega y sale la nota con su voucher.
        const r = await cobrarEncargoTarjeta(e)
        if (r.via === 'rechazado') {
          setError(r.mensaje)
          return
        }
        if (r.via === 'pinpad') {
          // r.folio YA es el folio de la venta (orden); el del encargo se relee.
          const { folioEncargo } = await foliosParaNota(e, r.ordenId)
          await marcarEncargoEntregado(sb, e.id)
          await sacarTicket(r.ordenId, notaDeEncargo(e, r.folio ?? '—', folioEncargo, 'tarjeta', r.voucher))
          setEntregarRapido(null)
          setError(null)
          setAviso(`Cobrado con terminal y entregado a ${e.cliente}. Pasó al historial.`)
          await cargar(false)
          return
        }
        // La terminal no está conectada: se cobra a mano en la pinpad y se
        // registra como tarjeta; igual se entrega.
        const saldoM = await cobrarYSacarNota(e, 'tarjeta')
        await marcarEncargoEntregado(sb, e.id)
        setEntregarRapido(null)
        setError(null)
        setAviso(`La terminal no está conectada: cobra ${mxn(saldoM)} en la pinpad a mano. Entregado a ${e.cliente}, pasó al historial.`)
        await cargar(false)
        return
      }
      const saldo = await cobrarYSacarNota(e, 'efectivo')
      // Recién cobrado queda 'pagado'; marcarlo entregado lo cierra al historial.
      await marcarEncargoEntregado(sb, e.id)
      setEntregarRapido(null)
      setError(null)
      setAviso(`Cobrado ${mxn(saldo)} y entregado a ${e.cliente}. Pasó al historial.`)
      await cargar(false)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(null)
    }
  }

  function limpiar() {
    setCliente(''); setTelefono(''); setFecha(''); setHora(''); setNota('')
    setParaViaje(false); setConocido(null)
    setPiezas({}); setBusca(''); setNuevo(false); setEditando(null)
    setEditandoEstado(null)
  }

  /**
   * Abre el formulario YA LLENO para corregir un encargo. En uno 'apartado' se
   * cambia todo —nombre, hora, piezas, nota—. En uno 'pagado' se cambian solo
   * los DATOS (nombre, hora, nota): lo que lleva queda bloqueado, porque ya
   * tiene venta e inventario y cambiarlo es modificar la venta (Historial).
   */
  function abrirEdicion(e: Encargo) {
    setEditando(e.id)
    setEditandoEstado(e.estado)
    setCliente(e.cliente)
    setTelefono(e.telefono ?? '')
    setFecha(e.fecha_entrega ?? '')
    setHora(e.hora_entrega ?? '')
    setNota(e.nota ?? '')
    setParaViaje(e.para_viaje)
    setConocido(null)
    setBusca('')
    // Los renglones del encargo, por producto, para que el selector ya traiga
    // las cantidades puestas y se puedan subir o bajar.
    setPiezas(
      Object.fromEntries(e.items.map((i) => [i.producto_id, i.cantidad])),
    )
    setNuevo(true)
    setAviso(null)
    setError(null)
    // Sube el contenedor que de verdad scrollea, para que el formulario ya
    // lleno quede a la vista; `window.scrollTo` aquí no hacía nada.
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function buscarCliente() {
    if (cliente.trim().length > 0) return // ya lo escribieron, no se pisa
    try {
      const c = await clientePorTelefono(sb, telefono)
      if (!c) return
      setCliente(c.cliente)
      setConocido(`${c.cliente} · ${c.encargos} encargo${c.encargos === 1 ? '' : 's'}`)
    } catch {
      // Un teléfono que no encuentra a nadie es lo normal con un cliente
      // nuevo, no un error que haya que enseñar en rojo. Se sigue a mano.
    }
  }

  async function apartar() {
    // La casa (15/12) pidió poder editar TODO —también lo que lleva— aunque el
    // encargo ya esté pagado. Un pagado cambia el encargo, no la venta ya
    // cobrada: `fn_encargo_editar` acepta ahora 'pagado' y no toca el corte ni
    // el inventario (si hay que ajustar el cobro, eso es «Modificar»). Por eso
    // ya no hay un camino aparte de «solo datos»: pagado y apartado editan
    // igual, con sus renglones.
    const items = Object.entries(piezas)
      .filter(([, n]) => n > 0)
      .map(([producto_id, cantidad]) => ({ producto_id, cantidad }))
    if (items.length === 0 || cliente.trim().length < 2) return
    setGuardando(true)
    try {
      if (editando) {
        // Corregir uno que ya existe: mismo camino, pero sin tocar el folio
        // (sigue pendiente) ni el anticipo.
        await editarEncargo(sb, editando, {
          cliente: cliente.trim(),
          items,
          telefono: telefono.trim() || undefined,
          fecha_entrega: fecha || undefined,
          hora_entrega: hora.trim() || undefined,
          nota: nota.trim() || undefined,
        })
        // El viaje no es parte de `fn_encargo_editar`; se sincroniza aparte,
        // igual que al apartar.
        await marcarEncargoDeViaje(sb, editando, paraViaje)
        setAviso(`Encargo de ${cliente.trim()} actualizado.`)
      } else {
        const id = await crearEncargo(sb, {
          cliente: cliente.trim(),
          items,
          telefono: telefono.trim() || undefined,
          fecha_entrega: fecha || undefined,
          hora_entrega: hora.trim() || undefined,
          nota: nota.trim() || undefined,
        })
        // El viaje va aparte y no como parámetro de crearEncargo: así se puede
        // marcar después, que es lo que pasa cuando el cliente lo dice al final.
        if (paraViaje) await marcarEncargoDeViaje(sb, id, true)
        setAviso(
          `Apartado para ${cliente.trim()}: ${cuantas} pieza${cuantas === 1 ? '' : 's'}` +
            (paraViaje ? ' · va de viaje, empaque ya lo sabe.' : '.'),
        )
      }
      limpiar()
      await cargar(false)
      setError(null)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setGuardando(false)
    }
  }

  /**
   * Registra el anticipo que el modal reunió (monto + método).
   *
   * Con TARJETA (Terminal 1, Banorte) el importe va a la PINPAD: aparece en la
   * terminal, el cliente pone la tarjeta y, al aprobar, el servidor registra el
   * anticipo por el mismo camino de siempre. Si la terminal no está conectada,
   * cae al registro manual de antes (se cobra a mano en la pinpad). Efectivo,
   * Inbursa (Terminal 2) y transferencia se cobran a mano y solo se registran.
   */
  async function confirmarAnticipo(monto: number, metodo: MetodoAnticipo) {
    const e = anticipoPara
    if (!e) return

    if (metodo === 'tarjeta') {
      setAnticipoPara(null)
      setEnTerminal(monto)
      let r
      try {
        r = await obtenerTerminal(sb).cobrar({
          anticipo: { encargo_id: e.id, monto },
          idempotencyKey: crypto.randomUUID(),
          empleadoId: empleado?.id ?? null,
        })
      } catch (err) {
        setError(mensajeDeError(err))
        setEnTerminal(null)
        return
      } finally {
        setEnTerminal(null)
      }
      if (r.ok) {
        setAviso(
          `${e.cliente} dejó ${mxn(monto)} con terminal.` +
            (r.modo && r.modo !== 'PRD' ? ` (modo PRUEBA ${r.modo}: no se cobró de verdad)` : '') +
            ' Entró al corte del turno.',
        )
        await cargar(false)
        setError(null)
      } else if (r.estado === 'no_configurado') {
        // La terminal no está conectada: se registra como antes y se cobra a mano.
        try {
          const acumulado = await registrarAnticipo(sb, e.id, monto, 'tarjeta')
          setAviso(
            `La terminal no está conectada: cobra ${mxn(monto)} en la pinpad a mano. ` +
              `Quedó registrado (lleva ${mxn(acumulado)} de ${mxn(e.total)}).`,
          )
          await cargar(false)
          setError(null)
        } catch (err) {
          setError(mensajeDeError(err))
        }
      } else {
        // Rechazada / sin respuesta / error: se enseña tal cual, no se registra.
        setError(r.mensaje)
      }
      return
    }

    // Efectivo / Inbursa / transferencia: el dinero ya se cobró a mano en su
    // aparato o cuenta; esto solo lo mete al corte con su método. El servidor
    // acota el monto contra el total del encargo.
    setOcupado(e.id)
    try {
      const acumulado = await registrarAnticipo(sb, e.id, monto, metodo)
      const comoPago =
        metodo === 'efectivo'
          ? 'en efectivo'
          : metodo === 'inbursa'
            ? 'con Inbursa'
            : 'por transferencia'
      setAviso(
        `${e.cliente} dejó ${mxn(monto)} ${comoPago}. Lleva ${mxn(acumulado)} de ${mxn(e.total)} ` +
          `y entró al corte del turno.`,
      )
      setAnticipoPara(null)
      await cargar(false)
      setError(null)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(null)
    }
  }

  /**
   * Modificar un encargo PAGADO (cambiar lo que lleva): pide el PIN de gerencia,
   * verifica que su venta sea modificable (del turno actual) y manda a la caja
   * en modo «Modificando», reusando el camino de modificar una venta. Al cobrar
   * la nueva, el servidor re-liga el encargo a la orden nueva. Si se pagó en un
   * turno ya cerrado, no se puede: se avisa y se manda a usar devolución.
   */
  async function autorizarModificacion(_nombre: string, jefeId: string) {
    const e = modificando
    if (!e) return
    setModificando(null)
    try {
      const d = await ordenModificableDeEncargo(sb, e.id)
      if (!d.modificable || !d.orden_id) {
        setError(d.motivo ?? 'Ese encargo no se puede modificar.')
        return
      }
      limpiarOrden()
      setModificacion({
        ordenVieja: d.orden_id,
        folioVieja: d.folio ?? 0,
        credito: Number(d.total ?? 0),
        autorizadoPor: jefeId,
        encargoId: e.id,
      })
      navigate('/')
    } catch (err) {
      setError(mensajeDeError(err))
    }
  }

  /**
   * «Eliminar» un encargo: lo saca del día y lo manda al Historial marcado
   * «Eliminado por <cajero>» (el servidor guarda quién, de la sesión). Uno sin
   * pagar no toca dinero: se elimina directo. Uno PAGADO devuelve —dinero fuera
   * del corte, pan al inventario— y eso lo autoriza gerencia con su PIN, así que
   * abre el modal; el resto lo hace `autorizarEliminar`.
   */
  async function eliminar(e: Encargo) {
    if (e.estado === 'pagado') {
      setEliminarPagado(e)
      return
    }
    if (!window.confirm(`¿Eliminar el encargo de ${e.cliente}? Sus ${e.piezas} piezas vuelven a quedar libres. Queda en el Historial como «Eliminado por ${empleado?.nombre ?? 'caja'}».`)) return
    setOcupado(e.id)
    try {
      await eliminarEncargo(sb, e.id)
      setAviso(`Encargo de ${e.cliente} eliminado. Quedó en el Historial.`)
      await cargar(false)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(null)
    }
  }

  /**
   * Eliminar un encargo PAGADO: la gerencia ya puso su PIN. Devuelve la venta
   * (dinero fuera del corte, pan al inventario; solo del turno actual) y lo deja
   * en el Historial como «Eliminado por <cajero>».
   */
  async function autorizarEliminar(_nombre: string, jefeId: string) {
    const e = eliminarPagado
    if (!e) return
    setEliminarPagado(null)
    setOcupado(e.id)
    try {
      await eliminarEncargo(sb, e.id, jefeId)
      setAviso(`Encargo pagado de ${e.cliente} eliminado y devuelto. Quedó en el Historial.`)
      await cargar(false)
      setError(null)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(null)
    }
  }

  /**
   * «No vino»: el cliente no se presentó. Lo saca del día y libera las piezas,
   * pero —a diferencia de lo que teme la casa— NO lo borra: queda en el
   * Historial marcado «No vino», para volver a verlo si el cliente se confundió
   * de día o se anotó mal.
   */
  async function noVino(e: Encargo) {
    if (!window.confirm(`¿Marcar que ${e.cliente} NO vino por su encargo? Se quita del día y sus ${e.piezas} piezas vuelven a quedar libres. NO se borra: queda en el Historial como «No vino».`)) return
    setOcupado(e.id)
    try {
      await marcarEncargoNoVino(sb, e.id)
      setAviso(`${e.cliente} no vino. Quedó en el Historial como «No vino».`)
      await cargar(false)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(null)
    }
  }

  /**
   * «Sí vino»: un encargo del Historial marcado «No vino» cuyo cliente al final
   * llegó. Se reactiva a 'apartado' y se manda al carrito para cobrarlo por el
   * camino normal. Si falla al cargar el carrito, queda reactivado en
   * pendientes (no es un estado roto: se puede cobrar desde ahí).
   */
  async function reactivarYCobrar(e: Encargo) {
    if (
      itemsEnCarrito.length > 0 &&
      !window.confirm('El ticket de la caja ya trae cosas. ¿Se tiran para cobrar este encargo?')
    ) {
      return
    }
    setOcupado(e.id)
    try {
      await reactivarEncargo(sb, e.id)
    } catch (err) {
      setError(mensajeDeError(err))
      setOcupado(null)
      return
    }
    // Ya en 'apartado': el camino de cobro de siempre (carrito → nota al cubrir).
    await llevarAlCarrito({ ...e, estado: 'apartado' })
  }

  /**
   * El cliente ya pagó y pasa a recoger su encargo: se marca entregado. No
   * cobra ni mueve inventario (eso ya se hizo al pagar); solo lo saca de la
   * cola de pendientes y lo manda al historial.
   */
  async function entregar(e: Encargo) {
    setOcupado(e.id)
    try {
      await marcarEncargoEntregado(sb, e.id)
      setAviso(`Encargo de ${e.cliente} entregado.`)
      await cargar(false)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(null)
    }
  }

  /**
   * «Agregar más» a un encargo YA PAGADO: el cliente quiere llevarse algo
   * además de lo que ya pagó. Abre la caja con su nombre puesto y el ticket
   * vacío, para cobrar lo EXTRA como una venta aparte (a su nombre). No se
   * toca el encargo pagado —su pan ya se descontó y su dinero ya está en su
   * corte—: re-cobrarlo entero descontaría el inventario dos veces. Así se
   * evita el «segundo encargo con el mismo nombre».
   */
  function agregarMas(e: Encargo) {
    if (
      itemsEnCarrito.length > 0 &&
      !window.confirm('El ticket de la caja ya trae cosas. ¿Se tiran para cobrarle lo de más a este cliente?')
    ) {
      return
    }
    limpiarOrden() // limpia también el nombre, por eso se pone después
    setNombreCliente(e.cliente)
    navigate('/')
  }

  const piezasApartadas = encargos.reduce((s, e) => s + e.piezas, 0)
  const dinero = encargos.reduce((s, e) => s + e.total, 0)

  return (
    <div className="h-dvh flex flex-col bg-sa-cream-paper overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 md:px-5 py-3 bg-sa-green-deep text-sa-cream flex-shrink-0">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0 min-w-0">
          <h1 className="font-display text-3xl">Encargos</h1>
          <p className="font-mono text-sm uppercase tracking-wide text-sa-cream/70 truncate">
            {encargos.length} apartados · {piezasApartadas} piezas · {mxn(dinero)}
          </p>
        </div>
        <div className="flex items-center gap-2 md:gap-3 shrink-0">
          <button
            onClick={() => (nuevo ? limpiar() : setNuevo(true))}
            className={`${btn} bg-sa-cream text-sa-green-deep`}
          >
            {nuevo ? 'Cerrar' : 'Apartar uno nuevo'}
          </button>
          <button
            onClick={() => navigate('/')}
            className={`${btn} bg-sa-cream-warm/10 hover:bg-sa-cream-warm/20 border border-sa-cream/20`}
          >
            Volver a la caja
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
        {error && (
          <p className="font-body bg-sa-strawberry/15 border-l-4 border-sa-strawberry rounded-sa px-4 py-3 text-sa-green-ink">
            {error}
          </p>
        )}
        {aviso && (
          <div className="flex items-start gap-3 bg-sa-mint/10 border-l-4 border-sa-mint rounded-sa px-4 py-3">
            <p className="font-body text-sm text-sa-green-ink flex-1">{aviso}</p>
            <button
              onClick={() => setAviso(null)}
              className="font-mono text-xs uppercase text-sa-green-ink/50"
            >
              Cerrar
            </button>
          </div>
        )}

        {/* Lo que ya esta en el horno, con su hora estimada. */}
        {horno.length > 0 && (
          <div className="flex items-center gap-3 flex-wrap bg-sa-cream-warm/60 rounded-sa px-4 py-3">
            <span className="font-mono text-[11px] uppercase tracking-wide text-sa-green-ink/60">
              En el horno
            </span>
            {horno.map((o) => {
              const f = faltaPara(o.listo_estimado)
              return (
                <span
                  key={o.id}
                  className={[
                    'rounded-full px-3 py-1 font-body text-sm',
                    f.tarde ? 'bg-sa-strawberry/20' : 'bg-white',
                  ].join(' ')}
                >
                  <b>{o.piezas_pedidas - o.piezas_hechas}</b> piezas · {f.texto}
                  <span className="text-sa-green-ink/45"> ({horaDeSalida(o.listo_estimado)})</span>
                </span>
              )
            })}
          </div>
        )}

        {nuevo && (
          <section className="bg-white rounded-sa shadow-sa-sm p-5 space-y-4">
            <p className="font-display text-xl text-sa-green-ink">
              {!editando ? 'Apartar un encargo' : 'Editar el encargo'}
            </p>
            <p className="font-body text-sm text-sa-green-ink/60 -mt-2">
              {!editando
                ? 'Se separa en almacén. No se descuenta del inventario hasta que se cobre.'
                : esEdicionPagada
                  ? 'Ya está pagado: puedes cambiar todo, incluso lo que lleva. Se corrige el encargo; la venta ya cobrada y el corte no se mueven.'
                  : 'Se corrige lo apartado: nombre, fecha, hora, piezas o nota. El folio se sigue asignando hasta que se cobre.'}
            </p>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                className="px-3 py-2.5 border border-sa-green-ink/15 rounded-sa text-sm"
                placeholder="¿Quién encarga?"
                value={cliente}
                onChange={(e) => setCliente(e.target.value)}
              />
              <input
                className="px-3 py-2.5 border border-sa-green-ink/15 rounded-sa text-sm"
                placeholder="Teléfono"
                inputMode="tel"
                value={telefono}
                onChange={(e) => {
                  setTelefono(e.target.value)
                  setConocido(null)
                }}
                // Se busca al SALIR del campo, no en cada tecla: una consulta
                // por dígito son diez viajes a la base para una sola captura,
                // y el nombre parpadearía mientras el cajero todavía teclea.
                onBlur={() => void buscarCliente()}
              />
              <input
                type="date"
                className="px-3 py-2.5 border border-sa-green-ink/15 rounded-sa text-sm"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
              />
              {/* Desplegable en 12 h, mañana y tarde, y no texto libre: lo
                  que guarda es «HH:MM», que `minutosDeHora` lee sin adivinar
                  nada. Antes llegaban «6», «6 pm» y «por la tarde», y el «6»
                  pelón se iba al final de la cola sin hora. */}
              <SelectorDeHora
                className="px-3 py-2.5 border border-sa-green-ink/15 rounded-sa text-sm bg-white"
                aria-label="Hora de entrega"
                value={hora}
                onChange={setHora}
              />
            </div>

            {conocido && (
              <p className="font-mono text-[11px] uppercase tracking-wide text-sa-green-deep">
                Ya lo conocemos · {conocido}
              </p>
            )}

            {/* Va de viaje: cambia CÓMO se empaca, así que empaque tiene que
                verlo antes de armarlo. Por eso se captura aquí y no al
                entregar, cuando ya sería tarde. */}
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={paraViaje}
                onChange={(e) => setParaViaje(e.target.checked)}
                className="w-5 h-5 accent-[color:var(--sa-green-deep)]"
              />
              <span className="font-body text-sm text-sa-green-ink">
                Va de viaje
                <span className="text-sa-green-ink/55"> · se empaca sellado</span>
              </span>
            </label>

            {esEdicionPagada && (
              /* Ya pagado y la casa decidió poder cambiarlo igual, sin PIN: el
                 cambio corrige el ENCARGO, no la venta ya cobrada (el corte y el
                 inventario se quedan con el pedido original). El ajuste del cobro
                 —cobrar la diferencia— era el módulo «Modificar» con PIN, parado
                 por ahora; mientras, lo extra se cobra con «Agregar más». */
              <div className="rounded-sa border border-sa-green-deep/30 bg-sa-strawberry/10 px-4 py-3">
                <p className="font-body text-sm text-sa-green-deep">
                  Este encargo <b>ya está pagado</b>. Si cambias lo que lleva, se
                  corrige el encargo pero la venta y el corte quedan con el pedido
                  original. Para cobrar algo de más, usa «Agregar más».
                </p>
              </div>
            )}
            <>
            <input
              className="w-full px-3 py-2.5 border border-sa-green-ink/15 rounded-sa text-sm"
              placeholder="Buscar sabor…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto">
              {filtradas.map((f) => {
                const { sabor, medida } = partirNombreDeVenta(f.nombre)
                const n = piezas[f.producto_id] ?? 0
                const foto = urlDeFoto(f.imagen_url, base)
                return (
                  <div
                    key={f.producto_id}
                    className={[
                      'flex items-center gap-2 rounded-sa border p-2',
                      n > 0 ? 'border-sa-green bg-sa-green/5' : 'border-sa-green-ink/10',
                    ].join(' ')}
                  >
                    {foto && <img src={foto} alt="" className="w-10 h-10 object-contain shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <p className="font-body text-sm text-sa-green-ink leading-tight truncate">
                        {sabor}
                      </p>
                      <p className="font-mono text-[10px] uppercase tracking-wide text-sa-green-ink/45">
                        {[
                          medida || medidaDeVenta(f).texto,
                          // `null` no es cero: las roscas, las trenzas, la
                          // Hojaldra de Corazon y los panes se hornean para el
                          // pedido, asi que no hay existencia que agotar. Leer
                          // ese null como «0 libres» escondia del mostrador
                          // justo lo que siempre se puede encargar.
                          f.paquetes_posibles === null
                            ? 'se hornea al pedido'
                            : `${f.paquetes_posibles} libre${f.paquetes_posibles === 1 ? '' : 's'}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() =>
                          setPiezas((p) => ({ ...p, [f.producto_id]: Math.max(0, n - 1) }))
                        }
                        disabled={n === 0}
                        className="w-8 h-8 rounded-full border border-sa-green-ink/15 text-sa-green-ink/60 disabled:opacity-25"
                      >
                        −
                      </button>
                      {/*
                        Se teclea, no solo se sube de uno en uno.

                        Los pastelitos de solo queso se encargan en cualquier
                        cantidad -- 13, 15, 17 -- y con un boton de "+" eso son
                        trece toques en una pantalla tactil, con el cliente al
                        telefono. El tope de 999 es para que un dedo pegado no
                        deje apartado un encargo de cien mil piezas.
                      */}
                      <input
                        type="text"
                        inputMode="numeric"
                        value={n === 0 ? '' : String(n)}
                        onChange={(e) =>
                          setPiezas((p) => ({
                            ...p,
                            [f.producto_id]: Math.min(999, Number(e.target.value.replace(/\D/g, '') || 0)),
                          }))
                        }
                        placeholder="0"
                        aria-label={`Cuántas de ${f.nombre}`}
                        className="font-mono text-sm w-10 text-center tabular-nums bg-transparent border-b border-sa-green-ink/15 focus:outline-none focus:border-sa-green"
                      />
                      <button
                        onClick={() => setPiezas((p) => ({ ...p, [f.producto_id]: n + 1 }))}
                        className="w-8 h-8 rounded-full bg-sa-green text-sa-cream"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
              </>

            <input
              className="w-full px-3 py-2.5 border border-sa-green-ink/15 rounded-sa text-sm"
              placeholder="Nota (para un bautizo, sin azúcar glass…)"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
            />

            <div className="flex items-center justify-between gap-4">
              <p className="font-body text-sm text-sa-green-ink/70">
                {cuantas > 0
                  ? `${cuantas} pieza${cuantas === 1 ? '' : 's'} · ${mxn(totalNuevo)}`
                  : 'Todavía no ha puesto nada'}
              </p>
              <div className="flex items-center gap-2">
                <button onClick={limpiar} className={`${btn} border border-sa-green-ink/15 text-sa-green-ink`}>
                  Cancelar
                </button>
                <button
                  onClick={() => void apartar()}
                  disabled={guardando || cliente.trim().length < 2 || cuantas === 0}
                  className="bg-sa-green hover:bg-sa-green-deep text-sa-cream px-6 py-2.5 rounded-sa font-medium text-sm disabled:opacity-40 transition-colors"
                >
                  {guardando
                    ? editando
                      ? 'Guardando…'
                      : 'Apartando…'
                    : editando
                      ? 'Guardar cambios'
                      : 'Apartar'}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Buscador de la lista: hallar a alguien por nombre o teléfono para
            cobrar, separar o agregar sin recorrer treinta tarjetas. Filtra la
            lista de abajo (pendientes o historial, según la pestaña). */}
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sa-green-ink/40">
            <Lupa className="w-5 h-5" />
          </span>
          <input
            className="w-full rounded-sa border border-sa-green-ink/15 bg-white py-3 pl-11 pr-11 text-base text-sa-green-ink placeholder:text-sa-green-ink/40 focus:border-sa-green focus:outline-none"
            placeholder="Buscar un encargo por nombre o teléfono…"
            value={buscaEncargo}
            onChange={(e) => setBuscaEncargo(e.target.value)}
            aria-label="Buscar un encargo por nombre o teléfono"
          />
          {buscaEncargo && (
            <button
              onClick={() => setBuscaEncargo('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full text-sa-green-ink/50 hover:bg-sa-cream-soft hover:text-sa-green-ink"
              aria-label="Borrar la búsqueda"
            >
              ✕
            </button>
          )}
        </div>

        {/* Dos listas: la cola de lo que viene, y lo que ya pasó. */}
        <div className="flex gap-2">
          {(['pendientes', 'historial'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setVista(v)}
              className={[
                btn,
                vista === v
                  ? 'bg-sa-green text-sa-cream'
                  : 'border border-sa-green-ink/15 text-sa-green-ink/60',
              ].join(' ')}
            >
              {v === 'pendientes'
                ? `Pendientes${encargos.length ? ` · ${encargos.length}` : ''}`
                : 'Historial'}
            </button>
          ))}
        </div>

        {vista === 'historial' ? (
          cargandoHistorial ? (
            <p className="font-mono text-sm text-sa-green-ink/50 text-center py-12">Cargando…</p>
          ) : historialVista.length === 0 ? (
            <div className="bg-white rounded-sa shadow-sa-sm p-8 text-center">
              {buscaEncargo.trim() ? (
                <>
                  <p className="font-display text-2xl text-sa-green-ink">Nadie con «{buscaEncargo.trim()}»</p>
                  <p className="font-body text-sa-green-ink/60 mt-2">
                    No hay encargos en el historial con ese nombre o teléfono.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-display text-2xl text-sa-green-ink">Todavía no hay historial</p>
                  <p className="font-body text-sa-green-ink/60 mt-2">
                    Aquí van quedando los encargos que ya se cobraron, se entregaron
                    o se cancelaron, para cuando alguien vuelva a preguntar.
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {historialVista.map((e) => (
                <Tarjeta
                  key={e.id}
                  e={e}
                  conFecha
                  acciones={
                    <>
                      <span
                        className={[
                          'font-mono text-sm uppercase tracking-wide rounded-full px-4 py-2',
                          // «No vino» y «Cancelado» se marcan en carmín profundo
                          // para que se distingan de un entregado normal al ojear.
                          e.estado === 'entregado'
                            ? 'text-sa-green-ink/60 bg-sa-cream-soft'
                            : 'text-sa-green-deep bg-sa-strawberry/15',
                        ].join(' ')}
                      >
                        {etiquetaEstadoEncargo(e.estado)}
                      </span>
                      {/* Si el «No vino» al final llegó: se reactiva y se cobra.
                          Solo para 'no_vino' —un cancelado es cancelado—. */}
                      {e.estado === 'no_vino' && (
                        <button
                          onClick={() => void reactivarYCobrar(e)}
                          disabled={ocupado === e.id}
                          className="bg-sa-green hover:bg-sa-green-deep text-sa-cream px-5 py-2.5 rounded-full font-mono text-sm uppercase tracking-wide disabled:opacity-40 transition-colors"
                          title="El cliente sí llegó: lo regresa a la caja para cobrarlo"
                        >
                          {ocupado === e.id ? '…' : 'Sí vino · cobrar'}
                        </button>
                      )}
                    </>
                  }
                />
              ))}
            </div>
          )
        ) : cargando ? (
          <p className="font-mono text-sm text-sa-green-ink/50 text-center py-12">Cargando…</p>
        ) : encargos.length === 0 ? (
          <div className="bg-white rounded-sa shadow-sa-sm p-8 text-center">
            <p className="font-display text-2xl text-sa-green-ink">No hay nada apartado</p>
            <p className="font-body text-sa-green-ink/60 mt-2">
              Cuando alguien encargue piezas, se separan aquí hasta que las
              pague.
            </p>
          </div>
        ) : porDia.length === 0 ? (
          <div className="bg-white rounded-sa shadow-sa-sm p-8 text-center">
            <p className="font-display text-2xl text-sa-green-ink">Nadie con «{buscaEncargo.trim()}»</p>
            <p className="font-body text-sa-green-ink/60 mt-2">
              No hay encargos pendientes con ese nombre o teléfono. Prueba en el
              Historial, o revisa cómo está escrito.
            </p>
          </div>
        ) : (
          /* Partidos por día de entrega, con su separador. Así se lee de un
             vistazo cuáles son de HOY, que es la única pregunta urgente. */
          <div className="space-y-5">
            {porDia.map((d) => (
              <div key={d.fecha ?? 'sin-fecha'} className="space-y-3">
                {/* Encabezado del día: grande y centrado, para leerlo de
                    lejos (lo pidió la casa). Debajo, el resumen de lo que hay
                    que empacar ESE día sumado por producto —la pregunta de
                    quien prepara, sin sumar a mano las tarjetas de abajo. */}
                <div className="text-center space-y-2 pt-1">
                  <div className="flex items-center justify-center gap-3">
                    <span className="hidden sm:block flex-1 border-b border-sa-green-ink/10" />
                    <p
                      className={[
                        'font-display text-3xl lg:text-4xl leading-none',
                        // Lo que se pasó de su día va en carmín profundo, no en
                        // el rosa salmón: ese rosa es un acento de la marca y a
                        // un metro de distancia se ve despintado -- justo lo
                        // que no puede pasarle a lo único urgente de la lista.
                        d.vencido
                          ? 'text-sa-green-deep bg-sa-strawberry/25 rounded-full px-5 py-2'
                          : 'text-sa-green-ink',
                      ].join(' ')}
                    >
                      {d.titulo}
                    </p>
                    <span className="hidden sm:block flex-1 border-b border-sa-green-ink/10" />
                  </div>
                  <p className="font-mono text-sm uppercase tracking-wide text-sa-green-ink/45">
                    {d.encargos.length} encargo{d.encargos.length === 1 ? '' : 's'}
                  </p>
                  {/* Resumen por producto del día: «4 Jamón y Queso · Chica ·
                      6 Fiesta · Mini…». Es lo que hay que cortar ese día,
                      sumado de todas las tarjetas de abajo. */}
                  <div className="flex flex-wrap justify-center gap-2">
                    {loQueHayQueEmpacar(d.encargos).map((p) => {
                      const { sabor, medida } = partirNombreDeVenta(p.producto)
                      return (
                        <span
                          key={p.producto_id}
                          className="inline-flex items-baseline gap-1.5 bg-white border border-sa-green-ink/10 rounded-full px-4 py-1.5"
                        >
                          <span className="font-display text-xl text-sa-green leading-none">
                            {p.cantidad}
                          </span>
                          <span className="font-body text-base text-sa-green-ink">{sabor}</span>
                          {medida && (
                            <span className="font-body text-sm text-sa-green-ink/55">· {medida}</span>
                          )}
                        </span>
                      )
                    })}
                  </div>
                </div>
                {/* Y dentro del día, por hora. La pregunta del mostrador a
                    media mañana es «¿qué sale a las 12?», y sumar con el dedo
                    una lista ordenada no es verla. Con un solo bloque de hora
                    el separador estorba más de lo que ayuda, así que no se
                    pinta. */}
                {d.horas.map((h) => (
                  <div key={h.minutos ?? 'sin-hora'} className="space-y-3">
                    {d.horas.length > 1 && (
                      <p className="font-mono text-sm uppercase tracking-[0.18em] text-sa-green font-semibold">
                        {h.titulo}
                      </p>
                    )}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      {h.encargos.map((e) => (
                        <Tarjeta
                          key={e.id}
                          e={e}
                          acciones={
                            <>
                              {e.estado === 'pagado' ? (
                                /* Ya pagado al 100%: lo único que falta es
                                   entregarlo. NO va Cancelar —un encargo cobrado
                                   no se cancela, se devuelve desde el Historial
                                   de la caja (con PIN de gerencia)—, solo
                                   Entregar, que lo saca de pendientes. */
                                <>
                                  {/* Editar un pagado EN LA MISMA PESTAÑA, sin
                                      PIN: nombre, teléfono, fecha, hora, nota y
                                      también LO QUE LLEVA. Corrige el encargo; la
                                      venta ya cobrada y el corte no se mueven.
                                      (El módulo «Modificar» con PIN —cancela la
                                      vieja, rearma la nueva y cobra la diferencia—
                                      se dejó montado y parado: la casa pidió
                                      quitarle la clave por ahora y reactivarlo
                                      después.) */}
                                  <button
                                    onClick={() => abrirEdicion(e)}
                                    disabled={ocupado === e.id}
                                    className={`${btn} border border-sa-green-ink/15 text-sa-green-ink/70`}
                                    title="Cambiar cualquier dato de este encargo ya pagado —incluso lo que lleva— aquí mismo, sin PIN"
                                  >
                                    Editar
                                  </button>
                                  {/* Si el cliente ya pagó pero quiere llevar
                                      algo MÁS: se cobra lo extra como una venta
                                      a su nombre, sin re-abrir el encargo pagado
                                      (eso descontaría el inventario dos veces). */}
                                  <button
                                    onClick={() => agregarMas(e)}
                                    disabled={ocupado === e.id}
                                    className={`${btn} border border-sa-green-ink/15 text-sa-green-ink/70`}
                                    title="El cliente ya pagó pero quiere llevar algo más: abre la caja a su nombre para cobrarle lo extra"
                                  >
                                    Agregar más
                                  </button>
                                  {/* El botón «Modificar» con PIN de gerencia
                                      (→ caja en modo «Modificando»: cancela la
                                      vieja, rearma la nueva y cobra la diferencia,
                                      solo del turno actual) se quitó por ahora:
                                      la casa pidió modificar SIN clave, aquí
                                      mismo, con «Editar» de arriba. El módulo
                                      sigue montado en el código —el estado
                                      `modificando`, `autorizarModificacion` y su
                                      ModalAutorizacion, más abajo— para
                                      reactivarlo después: basta volver a cablear
                                      un botón a `setModificando(e)`. */}
                                  {/* Eliminar un pagado DEVUELVE: el dinero sale
                                      del corte y el pan vuelve al inventario. Lo
                                      autoriza gerencia con su PIN (abre el modal)
                                      y queda en el Historial «Eliminado por». */}
                                  <button
                                    onClick={() => void eliminar(e)}
                                    disabled={ocupado === e.id}
                                    className={`${btn} border border-sa-green-deep/30 text-sa-green-deep`}
                                    title="Eliminar este encargo ya pagado: devuelve el dinero del corte y el pan al inventario (PIN de gerencia). Queda en el Historial como «Eliminado por»"
                                  >
                                    Eliminar
                                  </button>
                                  <button
                                    onClick={() => void entregar(e)}
                                    disabled={ocupado === e.id}
                                    className="bg-sa-green hover:bg-sa-green-deep text-sa-cream px-5 py-2.5 rounded-full font-mono text-sm uppercase tracking-wide disabled:opacity-40 transition-colors"
                                    title="El cliente ya pagó y pasa por su encargo: marcarlo entregado lo saca de pendientes"
                                  >
                                    {ocupado === e.id ? '…' : 'Entregar'}
                                  </button>
                                </>
                              ) : (
                                <>
                                  {/* Eliminar (antes «Cancelar»): lo saca del día
                                      y lo manda al Historial «Eliminado por
                                      <cajero>». Sin pagar no toca dinero, así que
                                      no pide PIN. */}
                                  <button
                                    onClick={() => void eliminar(e)}
                                    disabled={ocupado === e.id}
                                    className={`${btn} border border-sa-green-ink/15 text-sa-green-ink/70`}
                                    title="Elimina el encargo: lo manda al Historial como «Eliminado por» con tu nombre. Las piezas vuelven a quedar libres"
                                  >
                                    Eliminar
                                  </button>
                                  {/* «No vino»: el cliente no se presentó. Lo
                                      saca del día pero NO lo borra —queda en el
                                      Historial como «No vino»—, que es justo lo
                                      que pidió la casa. */}
                                  <button
                                    onClick={() => void noVino(e)}
                                    disabled={ocupado === e.id}
                                    className={`${btn} border border-sa-green-deep/30 text-sa-green-deep`}
                                    title="El cliente no vino por su encargo: lo saca del día y libera las piezas, pero queda guardado en el Historial"
                                  >
                                    No vino
                                  </button>
                                  {/* Editar: abre el formulario de arriba ya
                                      lleno para corregir nombre, hora, piezas o
                                      nota. Solo mientras no se cobra. */}
                                  <button
                                    onClick={() => abrirEdicion(e)}
                                    disabled={ocupado === e.id}
                                    className={`${btn} border border-sa-green-ink/15 text-sa-green-ink/70`}
                                  >
                                    Editar
                                  </button>
                                  {/* Anticipo en gris: abonar es parcial y NO da
                                      nota. Se esconde cuando ya está cubierto. */}
                                  {e.anticipo < e.total && (
                                    <button
                                      onClick={() => setAnticipoPara(e)}
                                      disabled={ocupado === e.id}
                                      className={`${btn} border border-sa-green-ink/15 text-sa-green-ink/70`}
                                    >
                                      Anticipo
                                    </button>
                                  )}
                                  {/* Cobrar: lo manda al carrito ya precargado,
                                      donde se elige cómo paga, se puede agregar
                                      algo más, y la nota sale al cubrir el
                                      total. Es la acción que cierra la visita,
                                      así que va en color. */}
                                  <button
                                    onClick={() => void llevarAlCarrito(e)}
                                    disabled={ocupado === e.id}
                                    className="bg-sa-green hover:bg-sa-green-deep text-sa-cream px-5 py-2.5 rounded-full font-mono text-sm uppercase tracking-wide disabled:opacity-40 transition-colors"
                                    title="Lo pasa al carrito de la caja ya precargado: ahí eliges cómo paga, agregas lo que se lleve de más, y la nota sale al cubrir el total"
                                  >
                                    {ocupado === e.id ? '…' : 'Cobrar'}
                                  </button>
                                  {/* «Cobrar y entregar»: el cliente paga y se
                                      lleva su encargo en el mismo acto. Al tocar,
                                      se despliegan Efectivo / Terminal; al elegir,
                                      cobra, saca la nota y lo manda al historial.
                                      Un toque menos que Cobrar + Entregar. */}
                                  {entregarRapido !== e.id ? (
                                    <button
                                      onClick={() => { setEntregarRapido(e.id); setCobroDirecto(null) }}
                                      disabled={ocupado === e.id}
                                      className={`${btn} border border-sa-green text-sa-green`}
                                      title="El cliente paga y se lleva su encargo ahora: cobra, saca la nota y lo pasa al historial en un paso"
                                    >
                                      Cobrar y entregar
                                    </button>
                                  ) : (
                                    <>
                                      <button
                                        onClick={() => void cobrarYEntregar(e, 'efectivo')}
                                        disabled={ocupado === e.id}
                                        className="bg-sa-green hover:bg-sa-green-deep text-sa-cream px-5 py-2.5 rounded-full font-mono text-sm uppercase tracking-wide disabled:opacity-40 transition-colors"
                                        title="Cobra en efectivo, saca la nota y lo entrega (pasa al historial)"
                                      >
                                        {ocupado === e.id ? '…' : 'Entregar · efectivo'}
                                      </button>
                                      <button
                                        onClick={() => void cobrarYEntregar(e, 'tarjeta')}
                                        disabled={ocupado === e.id}
                                        className="bg-sa-green-ink hover:bg-sa-green-ink/85 text-sa-cream px-5 py-2.5 rounded-full font-mono text-sm uppercase tracking-wide disabled:opacity-40 transition-colors"
                                        title="Cobra con la terminal, saca la nota y lo entrega (pasa al historial)"
                                      >
                                        Entregar · terminal
                                      </button>
                                      <button
                                        onClick={() => setEntregarRapido(null)}
                                        disabled={ocupado === e.id}
                                        className={`${btn} border border-sa-green-ink/15 text-sa-green-ink/60`}
                                      >
                                        No
                                      </button>
                                    </>
                                  )}
                                </>
                              )}
                              {/* Respaldo: si el encargo no se pudo pasar al
                                  carrito (un renglón salió del menú), se cobra
                                  directo aquí y la nota sale por el navegador. */}
                              {cobroDirecto === e.id && (
                                <>
                                  <button
                                    onClick={() => void cobrarDirecto(e, 'efectivo')}
                                    disabled={ocupado === e.id}
                                    className="bg-sa-green hover:bg-sa-green-deep text-sa-cream px-5 py-2.5 rounded-full font-mono text-sm uppercase tracking-wide disabled:opacity-40 transition-colors"
                                  >
                                    {ocupado === e.id ? '…' : 'Cobrar efectivo'}
                                  </button>
                                  <button
                                    onClick={() => void cobrarDirecto(e, 'tarjeta')}
                                    disabled={ocupado === e.id}
                                    className="bg-sa-green-ink hover:bg-sa-green-ink/85 text-sa-cream px-5 py-2.5 rounded-full font-mono text-sm uppercase tracking-wide disabled:opacity-40 transition-colors"
                                  >
                                    Cobrar terminal
                                  </button>
                                </>
                              )}
                            </>
                          }
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <ModalAnticipo
        open={anticipoPara !== null}
        cliente={anticipoPara?.cliente ?? ''}
        total={anticipoPara?.total ?? 0}
        yaAnticipado={anticipoPara?.anticipo ?? 0}
        ocupado={anticipoPara != null && ocupado === anticipoPara.id}
        onClose={() => setAnticipoPara(null)}
        onCobrar={(monto, metodo) => void confirmarAnticipo(monto, metodo)}
      />

      {/* Módulo «Modificar» con PIN (al autorizar manda a la caja en modo
          «Modificando»: cancela la vieja, rearma la nueva y cobra la
          diferencia). PARADO por ahora —la casa pidió modificar sin clave, en
          la pestaña, con «Editar»—. Se deja montado para reactivarlo después:
          basta cablear un botón a `setModificando(e)`; mientras, nada lo abre. */}
      <ModalAutorizacion
        open={modificando !== null}
        accion={`modificar el encargo de ${modificando?.cliente ?? ''}`}
        onClose={() => setModificando(null)}
        onAutorizado={(nombre, jefeId) => void autorizarModificacion(nombre, jefeId)}
      />

      {/* PIN de gerencia para ELIMINAR un encargo ya pagado: devuelve el dinero
          del corte y el pan al inventario, así que lo autoriza gerencia. */}
      <ModalAutorizacion
        open={eliminarPagado !== null}
        accion={`eliminar y devolver el encargo pagado de ${eliminarPagado?.cliente ?? ''}`}
        onClose={() => setEliminarPagado(null)}
        onAutorizado={(nombre, jefeId) => void autorizarEliminar(nombre, jefeId)}
      />

      {/* Cobrando el anticipo en la pinpad: el importe ya está en la terminal.
          No se cierra esta pantalla hasta que la terminal conteste. */}
      {enTerminal != null && (
        <div className="fixed inset-0 z-50 bg-sa-green-deep flex flex-col items-center justify-center gap-5 px-8 text-sa-cream text-center">
          <svg className="animate-spin w-14 h-14 text-sa-cream/70" fill="none" viewBox="0 0 24 24" aria-hidden="true">
            <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
            <path className="opacity-80" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
          <p className="font-display text-4xl leading-tight">Cobra en la terminal</p>
          <p className="font-display text-6xl">{mxn(enTerminal)}</p>
          <p className="font-body text-base text-sa-cream/70 max-w-sm">
            El anticipo ya está en la pinpad de Banorte: acerca, inserta o desliza la
            tarjeta. No cierres esta pantalla hasta que conteste.
          </p>
        </div>
      )}
    </div>
  )
}
