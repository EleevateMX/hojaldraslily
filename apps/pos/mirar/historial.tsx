/** El Historial de encargos: entregado, cancelado y «No vino» (con «Sí vino · cobrar»). */
import { createRoot } from 'react-dom/client'
import { etiquetaEstadoEncargo, type Encargo } from '../../../packages/supabase/src/queries/produccion'
import { Tarjeta } from '../src/pages/Encargos'
import '../src/index.css'

const mk = (n: number, cliente: string, estado: Encargo['estado'], items: Encargo['items'], nota: string | null = null): Encargo => ({
  id: String(n), folio: estado === 'entregado' ? 40 + n : null, cliente, telefono: '9991234567',
  fecha_entrega: '2026-12-01', hora_entrega: '12:00', estado, anticipo: 0, para_viaje: false,
  nota, creado_por: 'Lily', created_at: '2026-12-01T10:00:00Z', empacado_at: null, empacado_por: null,
  items, total: items.reduce((s, i) => s + i.cantidad * i.precio_unitario, 0),
  piezas: items.reduce((s, i) => s + i.cantidad, 0),
})
const it = (producto: string, cantidad: number, precio: number) =>
  ({ id: producto, producto_id: producto, producto, imagen_url: 'jamon-y-queso.png', cantidad, precio_unitario: precio })

const hist = [
  mk(1, 'Marisol Pech', 'entregado', [it('Jamón y Queso · Chica · 24 cuadros', 2, 310)]),
  mk(2, 'Jorge Canul', 'no_vino', [it('Fiesta · Grande · 48 cuadros', 1, 660)], ' · No vino (01/12)'),
  mk(3, 'Oficina Sur', 'cancelado', [it('Jamón y Queso · Grande · 48 cuadros', 1, 540)], ' · Cancelado: pidió cancelar'),
]

function Acciones({ e }: { e: Encargo }) {
  return (
    <>
      <span className={`font-mono text-[11px] uppercase tracking-wide rounded-full px-3 py-1.5 ${e.estado === 'entregado' ? 'text-sa-green-ink/60 bg-sa-cream-soft' : 'text-sa-green-deep bg-sa-strawberry/15'}`}>
        {etiquetaEstadoEncargo(e.estado)}
      </span>
      {e.estado === 'no_vino' && (
        <button className="bg-sa-green text-sa-cream px-4 py-2 rounded-full font-mono text-xs uppercase tracking-wide">
          Sí vino · cobrar
        </button>
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <div className="p-4" style={{ background: 'var(--sa-cream-paper)', minHeight: '100vh' }}>
    <p className="font-display text-xl text-sa-green-ink mb-3">Historial</p>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      {hist.map((e) => <Tarjeta key={e.id} e={e} conFecha acciones={<Acciones e={e} />} />)}
    </div>
  </div>,
)
