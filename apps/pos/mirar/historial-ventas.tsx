/** El Historial de ventas de la caja: vista «Todo el historial» con rangos. */
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { mxn, horaEnMerida, fechaHoraEnMerida } from '../../../packages/utils/src'
import type { VentaDelTurno } from '../../../packages/supabase/src/queries/ordenes'
import '../src/index.css'

const v = (folio: number, dia: string, total: number, metodo: string, items: [string, number, number][], estado = 'pendiente', canal = 'pos'): VentaDelTurno => ({
  id: String(folio), folio, created_at: `${dia}T18:30:00Z`, total, metodo_pago: metodo as never, canal,
  pagado: true, estado: estado as never, cancelada_motivo: estado === 'cancelada' ? 'hojaldra cruda' : null, modificada_en: null,
  items: items.map(([nombre, cantidad, precio]) => ({ nombre, cantidad, precio })),
})
const ventas = [
  v(1963, '2026-12-03', 420, 'tarjeta', [['Jamón y Queso · Chica · 24 cuadros', 1, 310], ['Coca Cola · Lata', 2, 55]]),
  v(1962, '2026-12-03', 470, 'efectivo', [['Fiesta · Mini · 12 cuadros', 2, 160], ['Pan de leche', 1, 150]]),
  v(1958, '2026-12-02', 310, 'tarjeta', [['Jamón y Queso · Chica · 24 cuadros', 1, 310]], 'cancelada'),
  v(1957, '2026-12-02', 330, 'efectivo', [['Guayaba · Mini · 12 cuadros', 2, 165]]),
  v(1951, '2026-12-01', 660, 'rappi', [['Fiesta · Grande · 48 cuadros', 1, 660]], 'pendiente', 'rappi'),
]

const chip = (a: boolean) => `font-mono text-xs uppercase tracking-wide px-4 py-2 rounded-full ${a ? 'bg-sa-green text-sa-cream' : 'bg-sa-cream-soft text-sa-green-ink/70'}`

function App() {
  const [vista, setVista] = useState<'turno' | 'todo'>('todo')
  const [rango, setRango] = useState('7 días')
  const RANGOS = ['Hoy', 'Ayer', '7 días', '30 días', 'Todo']
  return (
    <div className="h-dvh flex flex-col bg-sa-cream-paper overflow-hidden">
      <header className="bg-sa-green-deep text-sa-cream flex items-center gap-4 px-6 py-3">
        <button className="text-sa-cream/70 text-2xl">←</button>
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-sa-cream/50">Historial de tickets</p>
          <p className="font-display text-xl">{vista === 'turno' ? 'Ventas del turno' : 'Todas las ventas'}</p>
        </div>
      </header>
      <div className="border-b border-sa-green-ink/10 bg-white/50 px-6 py-3 space-y-3">
        <div className="flex gap-2">
          <button onClick={() => setVista('turno')} className={chip(vista === 'turno')}>Este turno</button>
          <button onClick={() => setVista('todo')} className={chip(vista === 'todo')}>Todo el historial</button>
        </div>
        {vista === 'todo' && (
          <div className="flex gap-2 flex-wrap">
            {RANGOS.map((r) => (
              <button key={r} onClick={() => setRango(r)} className={`font-mono text-[11px] uppercase tracking-wide px-3 py-1.5 rounded-full border ${rango === r ? 'bg-sa-green-ink text-sa-cream border-sa-green-ink' : 'bg-white border-sa-green-ink/15 text-sa-green-ink/60'}`}>{r}</button>
            ))}
          </div>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-6">
        <div className="max-w-2xl mx-auto space-y-3">
          {ventas.map((x) => {
            const cancelada = x.estado === 'cancelada'
            return (
              <div key={x.id} className={`bg-white rounded-sa p-4 shadow-sa-sm ${cancelada ? 'opacity-60' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-display text-lg text-sa-green-ink">#{x.folio}</span>
                      <span className="font-mono text-xs text-sa-green-ink/50">{vista === 'todo' ? fechaHoraEnMerida(x.created_at) : horaEnMerida(x.created_at)}</span>
                      <span className="font-mono text-[10px] uppercase tracking-wide bg-sa-cream-soft text-sa-green-ink/60 px-2 py-0.5 rounded-full">{x.canal === 'rappi' ? 'Rappi' : (x.metodo_pago ?? '—')}</span>
                      {cancelada && <span className="font-mono text-[10px] uppercase tracking-wide bg-sa-green-deep text-sa-cream px-2 py-0.5 rounded-full">Cancelada</span>}
                    </div>
                    <div className="mt-1.5 font-mono text-sm text-sa-green-ink/70 space-y-0.5">
                      {x.items.map((it, i) => <div key={i} className="truncate">×{it.cantidad} {it.nombre}</div>)}
                    </div>
                    {cancelada && x.cancelada_motivo && <p className="mt-1 font-mono text-xs text-sa-green-deep">Motivo: {x.cancelada_motivo}</p>}
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className={`font-display text-xl text-sa-green-ink ${cancelada ? 'line-through' : ''}`}>{mxn(x.total)}</div>
                    <div className="mt-2 flex flex-col gap-1.5 items-end">
                      <button className="font-mono text-xs uppercase tracking-wide bg-sa-green-ink/5 text-sa-green-ink/70 px-3 py-1.5 rounded-full border border-sa-green-ink/15">Reimprimir</button>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
