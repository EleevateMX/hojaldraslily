import { useCallback, useEffect, useRef, useState } from 'react'
import {
  listarOrdenesDeProduccion,
  listarEncargos,
  suscribirProduccion,
  armarMoldes,
  apuntarMasas,
  entrarConPin,
  empleadoDeLaSesion,
  salirDeSesion,
  vigilarSesion,
  type OrdenDeProduccion,
  type ItemDeProduccion,
  type EmpleadoSesion,
  type Encargo,
} from '@lily/supabase'
import { CandadoDeEstacion } from '@lily/ui'
import { mensajeDeError, crearPaciencia } from '@lily/utils'
import { Mesa, Pantalla, Hecho } from './vista'
import { sb } from './lib/sb'

/**
 * La pantalla de producción: la **P** del camino C → P → H → E.
 *
 * Va colgada donde trabajan los panaderos. Muestra lo que gerencia mandó a
 * hacer y deja marcar **cuántos moldes van armados**. Lo armado pasa a la
 * pantalla del Horno, que es quien los mete, los vigila y los saca.
 *
 * Ojo con lo que cambió: aquí ya **no** entra nada al inventario. Un molde
 * armado es masa, no es pan. Si se contara aquí, la caja podría vender una
 * hojaldra que sigue cruda. El inventario sube cuando el pan SALE del horno.
 *
 * Está pensada para usarse con las manos ocupadas y de lejos: números
 * grandes, botones grandes, y una sola pregunta por renglón — «¿cuántas
 * llevas?». Nada de menús ni de escribir.
 *
 * Entra con PIN y no suelta la sesión sola: marcar producción escribe en el
 * inventario, y eso lo hace personal identificado, no una pantalla anónima.
 * (Las estaciones de comandas todavía corren sin sesión; esa es la deuda que
 * queda anotada en CLAUDE.md.)
 */

/**
 * Cada 10 segundos.
 *
 * Lo pidió la casa así —«al sacarlo del horno se actualiza como a los 10s»— y
 * es el ritmo del mostrador: quien saca una charola grita «ya salió la
 * guayaba» y el cajero mira su pantalla ahí mismo. Con medio minuto, la caja
 * sigue diciendo que no hay pan mientras el pan está en la mesa, y el cajero
 * deja de creerle a la pantalla — que es el daño que no se arregla subiendo
 * el número después.
 */
const REFRESCO_MS = 10000

export default function App() {
  const [empleado, setEmpleado] = useState<EmpleadoSesion | null>(null)
  const [revisando, setRevisando] = useState(true)
  const [ordenes, setOrdenes] = useState<OrdenDeProduccion[]>([])
  // Los encargos de hoy, para decir «¿qué hay que tener antes de las 12?».
  // Se tragan su propio error: la mesa tiene que poder marcar moldes aunque
  // esa consulta falle.
  const [encargos, setEncargos] = useState<Encargo[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [ahora, setAhora] = useState(() => new Date())
  // La confirmación grande de abajo: a quien toca un botón con las manos en
  // la masa le hace falta ver que SÍ se guardó, en palabras.
  const [hecho, setHecho] = useState<string | null>(null)
  const quitarAviso = useRef<ReturnType<typeof setTimeout> | null>(null)
  function avisar(texto: string) {
    setHecho(texto)
    if (quitarAviso.current) clearTimeout(quitarAviso.current)
    quitarAviso.current = setTimeout(() => setHecho(null), 4000)
  }

  useEffect(() => {
    void (async () => {
      setEmpleado(await empleadoDeLaSesion(sb))
      setRevisando(false)
    })()
  }, [])

  // El reloj de la cabecera y el «se pasó de las 12» de cada renglón.
  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 30000)
    return () => clearInterval(t)
  }, [])

  // Una relectura que falla al volver del bloqueo (el WiFi reconectando, el
  // token renovándose en ese instante) no se pinta: se vuelve a intentar a
  // los 10 s. Solo se enseña el error cuando lleva un rato sin una buena.
  const paciencia = useRef(crearPaciencia())
  const cargar = useCallback(async (conSpinner = false) => {
    if (conSpinner) setCargando(true)
    try {
      const [o, e] = await Promise.all([
        listarOrdenesDeProduccion(sb),
        listarEncargos(sb).catch(() => [] as Encargo[]),
      ])
      setOrdenes(o)
      setEncargos(e)
      setError(null)
      paciencia.current.bien()
    } catch (e) {
      if (paciencia.current.seAcabo()) setError(mensajeDeError(e))
    } finally {
      setCargando(false)
    }
  }, [])

  // Al desbloquear la tableta: renovar el token, releer, y si la sesión ya no
  // está, volver al PIN.
  useEffect(
    () => vigilarSesion(sb, { alVolver: () => void cargar(), alSalir: () => setEmpleado(null) }),
    [cargar],
  )

  useEffect(() => {
    if (!empleado) return
    void cargar(true)
    // Se relee sola: gerencia manda a hacer desde su teléfono y esto tiene que
    // aparecer aquí sin que nadie vaya a recargar la pantalla. En vivo cuando
    // algo cambia, y cada 10 s por si el canal se cae.
    const t = setInterval(() => void cargar(), REFRESCO_MS)
    const off = suscribirProduccion(sb, () => void cargar())
    return () => {
      clearInterval(t)
      off()
    }
  }, [empleado, cargar])

  async function apuntar(item: ItemDeProduccion, masas: number | null) {
    setOcupado(item.id)
    setOrdenes((antes) =>
      antes.map((o) => ({
        ...o,
        items: o.items.map((i) => (i.id === item.id ? { ...i, masas } : i)),
      })),
    )
    try {
      await apuntarMasas(sb, item.id, masas)
      avisar(
        masas === null
          ? `${item.sabor}: se borró la cuenta de masas`
          : `Guardado: ${item.sabor}, ${masas === 1 ? 'queda 1 masa' : `quedan ${masas} masas`}`,
      )
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      await cargar()
      setOcupado(null)
    }
  }

  async function marcar(item: ItemDeProduccion, moldes: number) {
    setOcupado(item.id)
    // Se pinta de una vez para que el boton responda al dedo; si la base lo
    // rechaza, el cargar() de abajo deja la pantalla como esta de verdad.
    setOrdenes((antes) =>
      antes.map((o) => ({
        ...o,
        items: o.items.map((i) => (i.id === item.id ? { ...i, armados: moldes } : i)),
      })),
    )
    try {
      await armarMoldes(sb, item.id, moldes)
      const u = item.unidad === 'pieza' ? 'pieza' : 'molde'
      avisar(`${item.sabor}: van ${moldes} de ${item.moldes} ${u}s. Ya lo ven gerencia y empaque.`)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      await cargar()
      setOcupado(null)
    }
  }

  if (revisando) {
    return (
      <div className="min-h-screen grid place-items-center bg-sa-cream-paper">
        <p className="font-mono text-sm uppercase tracking-wide text-sa-green-ink/50">
          Un momento…
        </p>
      </div>
    )
  }

  if (!empleado)
    return (
      <CandadoDeEstacion
        estacion="Producción"
        logo={`${import.meta.env.BASE_URL}logo-negativo.png`}
        onEntrar={async (pin) => {
          const r = await entrarConPin(sb, pin)
          if (!r.ok || !r.empleado) return r.error ?? 'PIN incorrecto'
          setEmpleado(r.empleado)
          return null
        }}
      />
    )

  return (
    <Pantalla
      empleado={empleado}
      ordenes={ordenes}
      ahora={ahora}
      error={error}
      onSalir={() => void salirDeSesion(sb).then(() => setEmpleado(null))}
    >
      {cargando ? (
        <p className="font-mono text-sm uppercase tracking-wide text-sa-green-ink/45 text-center py-16">
          Cargando…
        </p>
      ) : (
        <Mesa
          ordenes={ordenes}
          encargos={encargos}
          ahora={ahora}
          ocupado={ocupado}
          onMarcar={(i, n) => void marcar(i, n)}
          onApuntarMasas={(i, m) => void apuntar(i, m)}
        />
      )}
      {hecho && <Hecho texto={hecho} />}
    </Pantalla>
  )
}