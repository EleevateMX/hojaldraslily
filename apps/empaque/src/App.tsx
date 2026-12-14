import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  listarEncargos,
  listarOrdenesDeProduccion,
  marcarEmpacado,
  suscribirProduccion,
  entrarConPin,
  empleadoDeLaSesion,
  salirDeSesion,
  vigilarSesion,
  type Encargo,
  type OrdenDeProduccion,
  type EmpleadoSesion,
} from '@lily/supabase'
import { CandadoDeEstacion } from '@lily/ui'
import { mensajeDeError, crearPaciencia } from '@lily/utils'
import { Tablero, Pantalla, ComoVaProduccion, columnasDeEmpaque, esDeHoy } from './vista'
import { sb } from './lib/sb'

/**
 * La pantalla de Empaque: la **E** del camino C → P → H → E.
 *
 * Es la última mesa. Llega el pan que salió del horno y de aquí sale metido en
 * su caja, con el nombre de quien lo encargó. Los **encargos son lo primero**
 * del negocio, y esta pantalla existe para que ninguno se quede sin empacar.
 *
 * Desde el 14/12/26 es un tablero por horas (ver `vista.tsx`): una columna por
 * hora de entrega, la que sigue en carmín, y cada encargo cambia de cara según
 * esté esperando pan, listo para empacar o ya empacado.
 *
 * Empacar no cobra ni descuenta: **apartar no es vender, y empacar tampoco**.
 * Lo único que descuenta y mete el dinero al corte es cobrarlo **en la caja**
 * — aquí no hay botón de cobrar, y es a propósito: mientras estuvo, esta mesa
 * era el único lugar donde se podía cobrar sin tener el cajón enfrente.
 */

/**
 * Cada 10 segundos.
 *
 * Lo pidió la casa así —«al sacarlo del horno se actualiza como a los 10s»— y
 * es el ritmo del mostrador. Con medio minuto, la pantalla sigue diciendo que
 * no hay pan mientras el pan está en la mesa, y la gente deja de creerle.
 */
const REFRESCO_MS = 10000

export default function App() {
  const [empleado, setEmpleado] = useState<EmpleadoSesion | null>(null)
  const [revisando, setRevisando] = useState(true)
  const [encargos, setEncargos] = useState<Encargo[]>([])
  // Las órdenes de producción, solo para saber qué sabor ya salió del horno.
  // Se tragan su propio error: sin ellas el tablero sigue sirviendo, solo
  // que ninguna tarjeta dice «esperando pan».
  const [ordenes, setOrdenes] = useState<OrdenDeProduccion[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [ahora, setAhora] = useState(() => new Date())

  useEffect(() => {
    void (async () => {
      setEmpleado(await empleadoDeLaSesion(sb))
      setRevisando(false)
    })()
  }, [])

  // El reloj de la cabecera y el «sigue · en 20 min» de las columnas.
  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 30000)
    return () => clearInterval(t)
  }, [])

  // Una relectura que falla al volver del bloqueo no se pinta: se reintenta
  // a los 10 s. El error se enseña cuando lleva un rato sin una buena.
  const paciencia = useRef(crearPaciencia())
  const cargar = useCallback(async (conSpinner = false) => {
    if (conSpinner) setCargando(true)
    try {
      const [e, o] = await Promise.all([
        listarEncargos(sb),
        listarOrdenesDeProduccion(sb, true).catch(() => [] as OrdenDeProduccion[]),
      ])
      setEncargos(e)
      setOrdenes(o)
      setError(null)
      paciencia.current.bien()
    } catch (e) {
      if (paciencia.current.seAcabo()) setError(mensajeDeError(e))
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(
    () => vigilarSesion(sb, { alVolver: () => void cargar(), alSalir: () => setEmpleado(null) }),
    [cargar],
  )

  useEffect(() => {
    if (!empleado) return
    void cargar(true)
    // Se relee sola: la caja aparta desde el mostrador y el horno saca pan;
    // las dos cosas tienen que verse aquí sin que nadie recargue.
    const t = setInterval(() => void cargar(), REFRESCO_MS)
    const off = suscribirProduccion(sb, () => void cargar())
    return () => {
      clearInterval(t)
      off()
    }
  }, [empleado, cargar])

  // Lo de HOY (incluye lo atrasado y lo de mañana temprano): es lo que cuenta
  // en el titular y en «listos hoy». Lo de otros días se ve, pero no suma.
  const { faltan, listos, total } = useMemo(() => {
    const deHoy = columnasDeEmpaque(encargos, ahora)
      .filter(esDeHoy)
      .flatMap((c) => c.encargos)
    const hechos = deHoy.filter((e) => e.empacado_at).length
    return { faltan: deHoy.length - hechos, listos: hechos, total: deHoy.length }
  }, [encargos, ahora])

  async function empacar(e: Encargo, empacado: boolean) {
    setOcupado(e.id)
    // Se pinta de una vez para que la tarjeta cambie al tocarla; si la base
    // lo rechaza, el cargar() de abajo deja la pantalla como está de verdad.
    setEncargos((antes) =>
      antes.map((x) =>
        x.id === e.id
          ? { ...x, empacado_at: empacado ? new Date().toISOString() : null, empacado_por: empacado ? empleado?.nombre ?? null : null }
          : x,
      ),
    )
    try {
      await marcarEmpacado(sb, e.id, empacado)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      await cargar()
      setOcupado(null)
    }
  }

  if (revisando) {
    return (
      <div className="min-h-screen grid place-items-center bg-sa-cream-paper">
        <p className="font-mono text-sm uppercase tracking-wide text-sa-green-ink/50">Un momento…</p>
      </div>
    )
  }

  if (!empleado)
    return (
      <CandadoDeEstacion
        estacion="Empaque"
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
      ahora={ahora}
      faltan={faltan}
      listos={listos}
      total={total}
      error={error}
      onSalir={() => void salirDeSesion(sb).then(() => setEmpleado(null))}
      franja={<ComoVaProduccion ordenes={ordenes} ahora={ahora} />}
    >
      {cargando ? (
        <p className="font-mono text-sm uppercase tracking-wide text-sa-green-ink/45 text-center py-16">Cargando…</p>
      ) : encargos.length === 0 ? (
        <div className="text-center py-20">
          <img src={`${import.meta.env.BASE_URL}hojaldra.png`} alt="" className="h-32 mx-auto opacity-70 mb-5" />
          <p className="font-display text-3xl">No hay nada apartado</p>
          <p className="font-body text-sa-green-ink/60 mt-2 max-w-sm mx-auto">
            Cuando la caja aparte un encargo, aparece aquí solo, en la columna de la hora en que pasan por él.
          </p>
        </div>
      ) : (
        <Tablero encargos={encargos} ordenes={ordenes} ahora={ahora} ocupado={ocupado} onEmpacar={(e, v) => void empacar(e, v)} />
      )}
    </Pantalla>
  )
}
