/**
 * El calendario grande de fechas de encargo, para MIRARLO.
 *
 *     cd apps/pos && pnpm dev  →  /mirar/selector-fecha.html
 *
 * Se abre con el panel desplegado para ver los días grandes y los atajos.
 */
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SelectorDeFecha } from '@lily/ui'
import '../src/index.css'

function Demo() {
  const [fecha, setFecha] = useState('')
  return (
    <div className="min-h-screen bg-sa-cream p-5">
      <h1 className="font-display text-xl text-sa-green-ink mb-1">Fecha de entrega</h1>
      <p className="font-body text-sm text-sa-green-ink/60 mb-4">
        Elegido: <b>{fecha || '(sin fecha)'}</b>
      </p>
      <div className="grid grid-cols-2 gap-3 max-w-md">
        <input className="px-3 py-2.5 border border-sa-green-ink/15 rounded-sa text-sm" placeholder="¿Quién encarga?" />
        <SelectorDeFecha
          className="px-3 py-2.5 border border-sa-green-ink/15 rounded-sa text-sm text-left w-full"
          value={fecha}
          onChange={setFecha}
        />
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Demo />)
