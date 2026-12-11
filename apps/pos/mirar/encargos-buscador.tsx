/**
 * El buscador de la lista de encargos, con datos reales de un día ocupado.
 *
 *     cd apps/pos && pnpm dev   →   http://localhost:5173/mirar/encargos-buscador.html
 *
 * Reusa el `Tarjeta` real y el mismo agrupado por día (`encargosPorDia`) y la
 * misma normalización (sin acentos + teléfono) que la pantalla. Así se ve cómo
 * queda el buscador arriba de la lista y cómo filtra en vivo.
 */
import { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { encargosPorDia, type Encargo } from '../../../packages/supabase/src/queries/produccion'
import { Tarjeta } from '../src/pages/Encargos'
import { Lupa } from '../src/components/pos/IconosUI'
import '../src/index.css'

const quitarAcentos = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

const hoy = new Date('2026-12-14T11:00:00')
const enc = (id: string, cliente: string, telefono: string | null, hora: string, estado: Encargo['estado'], total: number, items: Encargo['items']): Encargo =>
  ({ id, folio: estado === 'pagado' ? Number(id) + 100 : null, cliente, telefono, fecha_entrega: '2026-12-14', hora_entrega: hora, estado, anticipo: 0, para_viaje: false, nota: null, creado_por: 'Lily (gerencia)', created_at: '2026-12-12T20:00:00Z', empacado_at: null, empacado_por: null, total, piezas: items.reduce((s, i) => s + i.cantidad, 0), items }) as Encargo

const it = (producto: string, cantidad: number, precio: number): Encargo['items'][number] =>
  ({ id: producto + cantidad, producto_id: producto, cantidad, precio_unitario: precio, producto, imagen_url: null }) as Encargo['items'][number]

const DATOS: Encargo[] = [
  enc('1', 'María Pérez', '9991234567', '10:00', 'apartado', 440, [it('Jamón y Queso · Chica · 24 cuadros', 1, 440)]),
  enc('2', 'Aury Pérez', '9997289581', '12:00', 'pagado', 750, [it('Cóctel · 24 cuadros', 1, 440), it('Fiesta · Mini · 12 cuadros', 1, 225)]),
  enc('3', 'Jorge Canul', null, '12:00', 'apartado', 540, [it('Jamón y Queso · Grande · 48 cuadros', 1, 540)]),
  enc('4', 'Rosa Marín', '9995550308', '13:00', 'apartado', 225, [it('Fiesta · Mini · 12 cuadros', 1, 225)]),
  enc('5', 'Mariana Dzib', '9990001122', '13:00', 'pagado', 115, [it('Cóctel · 6 cuadros', 1, 115)]),
]

function Vista() {
  const [buscaEncargo, setBuscaEncargo] = useState('')
  const coincide = (e: Encargo, q: string) => {
    if (quitarAcentos(e.cliente).includes(q)) return true
    const soloDig = q.replace(/\D/g, '')
    return soloDig !== '' && (e.telefono ?? '').replace(/\D/g, '').includes(soloDig)
  }
  const vista = useMemo(() => {
    const q = quitarAcentos(buscaEncargo.trim())
    return q ? DATOS.filter((e) => coincide(e, q)) : DATOS
  }, [buscaEncargo])
  const porDia = useMemo(() => encargosPorDia(vista, hoy), [vista])

  return (
    <div className="max-w-3xl mx-auto p-4 space-y-4" style={{ background: 'var(--sa-cream-paper)', minHeight: '100vh' }}>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sa-green-ink/40">
          <Lupa className="w-5 h-5" />
        </span>
        <input
          className="w-full rounded-sa border border-sa-green-ink/15 bg-white py-3 pl-11 pr-11 text-base text-sa-green-ink placeholder:text-sa-green-ink/40 focus:border-sa-green focus:outline-none"
          placeholder="Buscar un encargo por nombre o teléfono…"
          value={buscaEncargo}
          onChange={(e) => setBuscaEncargo(e.target.value)}
        />
        {buscaEncargo && (
          <button
            onClick={() => setBuscaEncargo('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full text-sa-green-ink/50 hover:bg-sa-cream-soft hover:text-sa-green-ink"
          >
            ✕
          </button>
        )}
      </div>
      <div className="flex gap-2">
        <button className="font-mono text-sm uppercase tracking-wide px-5 py-2.5 rounded-full bg-sa-green text-sa-cream">Pendientes · {DATOS.length}</button>
        <button className="font-mono text-sm uppercase tracking-wide px-5 py-2.5 rounded-full border border-sa-green-ink/15 text-sa-green-ink/60">Historial</button>
      </div>
      {porDia.length === 0 ? (
        <div className="bg-white rounded-sa shadow-sa-sm p-8 text-center">
          <p className="font-display text-2xl text-sa-green-ink">Nadie con «{buscaEncargo.trim()}»</p>
          <p className="font-body text-sa-green-ink/60 mt-2">No hay encargos pendientes con ese nombre o teléfono.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {porDia.map((d) => (
            <div key={d.fecha ?? 'sin'} className="space-y-3">
              <p className="font-display text-2xl text-sa-green-ink text-center">{d.titulo}</p>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {d.encargos.map((e) => (
                  <Tarjeta key={e.id} e={e} acciones={<span className="font-mono text-xs uppercase text-sa-green-ink/50">{e.estado}</span>} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Vista />)
