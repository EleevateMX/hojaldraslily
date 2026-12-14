import { useCallback, useEffect, useRef, useState } from 'react'
import {
  listarOrdenesDeProduccion,
  listarEncargos,
  listarExistenciasPorMolde,
  listarMasasMesa,
  apuntarMasasMesa,
  hiceUnMolde,
  quitarUnMolde,
  suscribirProduccion,
  armarMoldes,
  entrarConPin,
  empleadoDeLaSesion,
  salirDeSesion,
  vigilarSesion,
  type OrdenDeProduccion,
  type ItemDeProduccion,
  type EmpleadoSesion,
  type Encargo,
  type Molde,
  llaveDeSabor,
  MASA,
} from '@lily/supabase'
import { CandadoDeEstacion } from '@lily/ui'
import { mensajeDeError, crearPaciencia } from '@lily/utils'
import { Mesa, Pantalla, Hecho, type PanDelCatalogo } from './vista'
import { sb } from './lib/sb'

/**
 * La pantalla de producción: la **P** del camino C → P → H → E.
 *
 * Va colgada donde trabajan los panaderos. Desde el 14/12/26 muestra SIEMPRE
 * todos los panes del menú (no solo lo que gerencia mandó): la mesa apunta
 * cuántas masas tiene (una cuenta para todos los panes: la masa es la misma)
 * y, con «+ Hice 1 molde», lo que va haciendo. Cada molde, del pan que sea,
 * gasta una masa. Lo armado pasa a la pantalla del Horno,
 * que es quien los mete, los vigila y los saca.
 *
 * Aquí **no** entra nada al inventario: un molde armado es masa, no es pan.
 * El inventario sube cuando el pan SALE del horno.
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
  const [catalogo, setCatalogo] = useState<PanDelCatalogo[]>([])
  // La cuenta única de masas de la mesa (null = nadie la ha apuntado).
  const [masas, setMasas] = useState<number | null>(null)
  // Los encargos de hoy, para decir «¿qué hay que tener antes de las 12?».
  // Se tragan su propio error: la mesa tiene que poder marcar aunque falle.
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
      // sigue contando en «hoy llevas».
      const [o, m, e, c] = await Promise.all([
        listarOrdenesDeProduccion(sb, true),
        listarMasasMesa(sb),
        listarEncargos(sb).catch(() => [] as Encargo[]),
        listarExistenciasPorMolde(sb).catch(() => null),
      ])
      setOrdenes(o)
      setMasas(m.get(llaveDeSabor(MASA)) ?? null)
      setEncargos(e)
      if (c) setCatalogo(c.map((x) => ({ sabor: x.sabor, imagen_url: x.imagen_url, categoria: x.categoria })))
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

  const masasTexto = (n: number | null) =>
    n === null ? 'sin cuenta de masas' : n === 1 ? 'queda 1 masa' : `quedan ${n} masas`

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
    <Pantalla
      empleado={empleado}
      ordenes={ordenes}
      masas={masas}
      ahora={ahora}
      error={error}
      onSalir={() => void salirDeSesion(sb).then(() => setEmpleado(null))}
    >
      {cargando ? (
        <p className="font-mono text-sm uppercase tracking-wide text-sa-green-ink/45 text-center py-16">Cargando…</p>
      ) : (
        <Mesa
          catalogo={catalogo}
          ordenes={ordenes}
          masas={masas}
          encargos={encargos}
          ahora={ahora}
          ocupado={ocupado}
          onMasas={(n: number | null) =>
            void hacer(MASA, async () => {
              const q = await apuntarMasasMesa(sb, MASA, n)
              return q === null ? 'Se borró la cuenta de masas' : `Guardado: ${q === 1 ? 'hay 1 masa' : `hay ${q} masas`} para todos los panes`
            })
          }
          onHice={(sabor: string, molde: Molde) =>
            void hacer(sabor, async () => {
              const r = await hiceUnMolde(sb, sabor, molde)
              return `${sabor}: +1 molde de ${molde} · ${masasTexto(r.masas)}. Ya lo ven el horno, gerencia y empaque.`
            })
          }
          onQuitar={(sabor: string) =>
            void hacer(sabor, async () => {
              const r = await quitarUnMolde(sb, sabor)
              return `${sabor}: se quitó 1 molde · ${masasTexto(r.masas)}`
            })
          }
          onMarcarPieza={(item: ItemDeProduccion, n: number) =>
            void hacer(item.id, async () => {
              await armarMoldes(sb, item.id, n)
              return `${item.sabor}: van ${n} de ${item.moldes} piezas`
            })
          }
        />
      )}
      {hecho && <Hecho texto={hecho} />}
    </Pantalla>
  )
}
