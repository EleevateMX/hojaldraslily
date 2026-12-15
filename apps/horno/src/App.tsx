import { useCallback, useEffect, useRef, useState } from 'react'
import {
  listarOrdenesDeProduccion,
  suscribirProduccion,
  entrarConPin,
  empleadoDeLaSesion,
  salirDeSesion,
  vigilarSesion,
  type OrdenDeProduccion,
  type EmpleadoSesion,
} from '@lily/supabase'
import { CandadoDeEstacion } from '@lily/ui'
import { mensajeDeError, crearPaciencia } from '@lily/utils'
import { Monitor, Pantalla, loQueSeHace } from './vista'
import { sb } from './lib/sb'

/**
 * La pantalla del Horno: la **H** del camino C → P → H → E.
 *
 * Desde el rediseño de la casa (15/12) ya NO marca «metí / ya salió». El
 * inventario sube cuando Producción marca (un molde armado ya es pan), así que
 * esta pantalla quedó **solo de vista**: muestra qué se está haciendo y para
 * cuándo, y se actualiza sola cuando Producción marca. Entra con PIN como las
 * demás estaciones (aunque ya no escribe nada: es coherencia con el resto).
 */

/** Cada 10 segundos, el ritmo del mostrador. */
const REFRESCO_MS = 10000

export default function App() {
  const [empleado, setEmpleado] = useState<EmpleadoSesion | null>(null)
  const [ordenes, setOrdenes] = useState<OrdenDeProduccion[]>([])
  const [error, setError] = useState<string | null>(null)
  const [ahora, setAhora] = useState(() => new Date())

  useEffect(() => {
    void empleadoDeLaSesion(sb).then(setEmpleado)
  }, [])

  const paciencia = useRef(crearPaciencia())
  const cargar = useCallback(async () => {
    try {
      // Con terminadas: lo que ya quedó listo hoy sigue viéndose en la repisa.
      setOrdenes(await listarOrdenesDeProduccion(sb, true))
      setError(null)
      paciencia.current.bien()
    } catch (e) {
      if (paciencia.current.seAcabo()) setError(mensajeDeError(e))
    }
  }, [])

  useEffect(
    () => vigilarSesion(sb, { alVolver: () => void cargar(), alSalir: () => setEmpleado(null) }),
    [cargar],
  )

  useEffect(() => {
    if (!empleado) return
    void cargar()
    const t = setInterval(() => void cargar(), REFRESCO_MS)
    const off = suscribirProduccion(sb, () => void cargar())
    return () => {
      clearInterval(t)
      off()
    }
  }, [empleado, cargar])

  // El reloj de la pantalla: un tic por segundo, del lado del navegador.
  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  if (!empleado) {
    return (
      <CandadoDeEstacion
        estacion="Horno"
        logo={`${import.meta.env.BASE_URL}logo-negativo.png`}
        onEntrar={async (pin) => {
          const r = await entrarConPin(sb, pin)
          if (!r.ok || !r.empleado) return r.error ?? 'PIN incorrecto'
          setEmpleado(r.empleado)
          return null
        }}
      />
    )
  }

  return (
    <Pantalla
      empleado={empleado}
      ahora={ahora}
      haciendo={loQueSeHace(ordenes, ahora).length}
      error={error}
      onSalir={() => void salirDeSesion(sb).then(() => setEmpleado(null))}
    >
      <Monitor ordenes={ordenes} ahora={ahora} />
    </Pantalla>
  )
}
