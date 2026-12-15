import { useCallback, useEffect, useRef, useState } from 'react'
import {
  listarOrdenesDeProduccion,
  listarMasasMesa,
  apuntarMasasMesa,
  armarMoldes,
  suscribirProduccion,
  entrarConPin,
  empleadoDeLaSesion,
  salirDeSesion,
  vigilarSesion,
  type OrdenDeProduccion,
  type ItemDeProduccion,
  type EmpleadoSesion,
  llaveDeSabor,
  MASA,
} from '@lily/supabase'
import { CandadoDeEstacion } from '@lily/ui'
import { mensajeDeError, crearPaciencia } from '@lily/utils'
import { Mesa, Pantalla, Hecho } from './vista'
import { sb } from './lib/sb'

/**
 * La pantalla de producción: la **P** del camino C → P → H → E.
 *
 * Va colgada donde trabajan los panaderos. Es **por lo que se manda a hacer**:
 * en blanco cuando no hay nada, y cada pan aparece al mandarlo y desaparece al
 * terminarlo. Arriba, UNA cuenta de masas para todos los panes, que se teclea y
 * suma a mano (48 = 1 masa, 24 = ½; ya no se descuenta sola). Lo que la mesa
 * marca pasa a la pantalla del Horno, que es quien los mete, los vigila y los
 * saca.
 *
 * Aquí **no** entra nada al inventario: un molde armado es masa, no es pan. El
 * inventario sube cuando el pan SALE del horno.
 *
 * Entra con PIN y no suelta la sesión sola: marcar producción escribe en la
 * base, y eso lo hace personal identificado, no una pantalla anónima.
 */

/** Cada 10 segundos, el ritmo del mostrador (ver la pantalla del Horno). */
const REFRESCO_MS = 10000

export default function App() {
  const [empleado, setEmpleado] = useState<EmpleadoSesion | null>(null)
  const [revisando, setRevisando] = useState(true)
  const [ordenes, setOrdenes] = useState<OrdenDeProduccion[]>([])
  // La cuenta única de masas de la mesa (null = nadie la ha apuntado).
  const [masas, setMasas] = useState<number | null>(null)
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

  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 30000)
    return () => clearInterval(t)
  }, [])

  // Una relectura que falla al volver del bloqueo no se pinta: se reintenta a
  // los 10 s. Solo se enseña el error cuando lleva un rato sin una buena.
  const paciencia = useRef(crearPaciencia())
  const cargar = useCallback(async (conSpinner = false) => {
    if (conSpinner) setCargando(true)
    try {
      // Con las terminadas: lo que la mesa hizo hoy y ya salió del horno
      // sigue contando en el cajón de «terminados».
      const [o, m] = await Promise.all([
        listarOrdenesDeProduccion(sb, true),
        listarMasasMesa(sb),
      ])
      setOrdenes(o)
      setMasas(m.get(llaveDeSabor(MASA)) ?? null)
      setError(null)
      paciencia.current.bien()
    } catch (err) {
      if (paciencia.current.seAcabo()) setError(mensajeDeError(err))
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
    const t = setInterval(() => void cargar(), REFRESCO_MS)
    const off = suscribirProduccion(sb, () => void cargar())
    return () => {
      clearInterval(t)
      off()
    }
  }, [empleado, cargar])

  /** Corre una acción de la mesa con su candado, su error y su relectura. */
  async function hacer(clave: string, accion: () => Promise<string>) {
    setOcupado(clave)
    try {
      avisar(await accion())
      setError(null)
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
        <p className="font-mono text-sm uppercase tracking-wide text-sa-green-ink/50">Un momento…</p>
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
    <Pantalla empleado={empleado} ahora={ahora} error={error} onSalir={() => void salirDeSesion(sb).then(() => setEmpleado(null))}>
      {cargando ? (
        <p className="font-mono text-sm uppercase tracking-wide text-sa-green-ink/45 text-center py-16">Cargando…</p>
      ) : (
        <Mesa
          ordenes={ordenes}
          masas={masas}
          ahora={ahora}
          ocupado={ocupado}
          onMasas={(n: number | null) =>
            void hacer(MASA, async () => {
              const q = await apuntarMasasMesa(sb, MASA, n)
              return q === null ? 'Se borró la cuenta de masas' : `Guardado: ${q === 1 ? 'hay 1 masa' : `hay ${q} masas`} para todos los panes`
            })
          }
          onMarcar={(item: ItemDeProduccion, total: number) =>
            void hacer(item.id, async () => {
              const r = await armarMoldes(sb, item.id, total)
              return `${item.sabor}: van ${r.armados} de ${r.pedidos}. Ya lo ven el horno, gerencia y empaque.`
            })
          }
        />
      )}
      {hecho && <Hecho texto={hecho} />}
    </Pantalla>
  )
}
