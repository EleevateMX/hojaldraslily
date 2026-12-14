import { useState } from 'react'
import {
  pedirRecargaPantallas, publicarCatalogo, cambiosDelCatalogo, contarCambios,
  type CambiosCatalogo, type PantallaRecargable,
} from '@lily/supabase'
import { mensajeDeError } from '@lily/utils'
import { sb } from './lib/sb'
import { cx } from './ui'
import { ResumenCambios } from './ResumenCambios'

type Pantalla = PantallaRecargable | 'todas'

/**
 * Las pantallas de Hojaldras, una por una (14/12/26). Antes la lista era la
 * de la barra de licuados (Kiosko, Barra, Cocina, Folios) y Producción, Horno
 * y Empaque se recargaban las tres juntas como «Cocina».
 */
const OPCIONES: { id: Pantalla; label: string; detalle: string }[] = [
  { id: 'caja', label: 'Caja', detalle: 'Espera a que no haya un ticket ni un cobro a medias' },
  { id: 'produccion', label: 'Producción', detalle: 'Al instante' },
  { id: 'horno', label: 'Horno', detalle: 'Al instante' },
  { id: 'empaque', label: 'Empaque', detalle: 'Al instante' },
  { id: 'cocina', label: 'Las 3 estaciones', detalle: 'Producción, Horno y Empaque juntas' },
  { id: 'pantalla', label: 'Pantalla del cliente', detalle: 'La que ve el cliente en el mostrador' },
  { id: 'kiosko', label: 'Kiosko', detalle: 'Espera a que no haya un pedido a medias' },
]

/**
 * "Actualizar pantallas": después de cambiar precios o productos (aquí o
 * en Costeos), este botón hace que las pantallas de la tienda se recarguen
 * solas — nadie tiene que caminar a picarles F5.
 *
 * El kiosko es el delicado: si hay un cliente con carrito o a media orden,
 * la señal se le queda pendiente y se aplica en cuanto la pantalla vuelva
 * al menú. Las demás (barra, cocina, folios) recargan al instante.
 */
export function BotonActualizarPantallas({ compacto = false }: { compacto?: boolean }) {
  const [abierto, setAbierto] = useState(false)
  const [enviando, setEnviando] = useState<Pantalla | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Publicar pasa por una ventana con el diff, igual que en Costeos: las
  // dos puertas al mismo acto tienen que enseñar lo mismo antes de tocarlo.
  const [revisando, setRevisando] = useState<CambiosCatalogo | null>(null)
  const [cargandoDiff, setCargandoDiff] = useState(false)

  async function abrirRevision() {
    setCargandoDiff(true)
    setError(null)
    setAviso(null)
    setAbierto(false)
    try {
      setRevisando(await cambiosDelCatalogo(sb))
    } catch (e) {
      setError(mensajeDeError(e))
      setTimeout(() => setError(null), 8000)
    } finally {
      setCargandoDiff(false)
    }
  }

  async function mandar(p: Pantalla) {
    setEnviando(p)
    setError(null)
    setAviso(null)
    try {
      // "Todas" es publicar: además de tocar el timbre guarda la foto del
      // catálogo, que es contra la que Costeos compara. Si aquí solo se
      // recargara, el contador de Costeos seguiría diciendo "sin publicar"
      // aunque las pantallas ya tuvieran el cambio.
      if (p === 'todas') await publicarCatalogo(sb)
      else await pedirRecargaPantallas(sb, p)
      setRevisando(null)
      setAviso(
        p === 'todas'
          ? 'Señal enviada. La caja y el kiosko se actualizan en cuanto no tengan algo a medias.'
          : p === 'caja'
            ? 'Señal enviada a la Caja: se actualiza en cuanto no haya un ticket ni un cobro a medias.'
            : p === 'kiosko'
              ? 'Señal enviada. El kiosko se actualiza en cuanto no tenga un pedido a medias.'
              : `Señal enviada: ${OPCIONES.find((o) => o.id === p)?.label ?? p} ya se está recargando.`,
      )
      setAbierto(false)
      setTimeout(() => setAviso(null), 6000)
    } catch (e) {
      setError(mensajeDeError(e))
      setTimeout(() => setError(null), 8000)
    } finally {
      setEnviando(null)
    }
  }

  return (
    <div className="relative inline-block">
      <div className="flex items-center gap-2">
        <button
          className={cx.btnPrimary}
          onClick={() => void abrirRevision()}
          disabled={enviando !== null || cargandoDiff}
        >
          {cargandoDiff
            ? 'Revisando…'
            : compacto
              ? '⟳ Actualizar pantallas'
              : '⟳ Actualizar pantallas de la tienda'}
        </button>
        <button
          className={cx.btnSec}
          onClick={() => setAbierto((v) => !v)}
          disabled={enviando !== null}
          title="Recargar una sola pantalla"
        >
          Una pantalla ▾
        </button>
      </div>

      {abierto && (
        <div className="absolute right-0 mt-2 z-20 bg-white border border-sa-green-ink/10 rounded-sa shadow-sa p-1.5 w-[300px]">
          <p className="px-3 pt-1 pb-2 text-[11px] leading-snug text-sa-green-ink/50">
            Recargar una sola pantalla de la tienda, para cuando se queda
            pegada o no tiene lo último. Publicar el catálogo es el botón de al
            lado.
          </p>
          {OPCIONES.map((o) => (
            <button
              key={o.id}
              onClick={() => void mandar(o.id)}
              disabled={enviando !== null}
              className="w-full text-left px-3 py-2 rounded-sa text-sa-green-ink hover:bg-sa-cream-soft disabled:opacity-50 flex items-center gap-3"
            >
              <span className="text-lg leading-none" aria-hidden>⟳</span>
              <span>
                <span className="block text-sm font-semibold">{enviando === o.id ? 'Enviando…' : o.label}</span>
                <span className="block text-[11px] text-sa-green-ink/50 leading-snug">{o.detalle}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {revisando && (
        <div className="fixed inset-0 z-50 bg-sa-green-ink/50 flex items-center justify-center p-4"
             onClick={() => setRevisando(null)}>
          <div className="bg-white rounded-sa-lg shadow-sa max-w-lg w-full p-6"
               onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-2xl text-sa-green-ink leading-tight">
              Esto es lo que va a ver la tienda
            </h3>
            <p className="text-xs text-sa-green-ink/55 mt-0.5 mb-4">
              {revisando.desde
                ? `Desde la última publicación, el ${revisando.desde}.`
                : 'Todavía no hay una publicación anterior.'}
            </p>

            <ResumenCambios c={revisando} />

            <div className="flex gap-2 justify-end mt-5">
              <button className={cx.btnSec} onClick={() => setRevisando(null)}>
                Cancelar
              </button>
              <button
                className={cx.btnPrimary}
                onClick={() => void mandar('todas')}
                disabled={enviando !== null}
              >
                {enviando ? 'Publicando…' : 'Actualizar la tienda'}
              </button>
            </div>
          </div>
        </div>
      )}

      {(aviso || error) && (
        <p
          className={`absolute right-0 top-full mt-2 z-10 whitespace-nowrap text-xs font-mono px-3 py-2 rounded-sa shadow-sa-sm ${
            error ? 'bg-sa-green-deep text-white' : 'bg-sa-mint/25 text-sa-green-ink'
          }`}
        >
          {error ?? aviso}
        </p>
      )}
    </div>
  )
}
