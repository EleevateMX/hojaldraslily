import { createRoot } from 'react-dom/client'
import ProductoFiscalTasaCero from '../src/pages/ProductoFiscalTasaCero'
import type { ProductoFiscal } from '@lily/supabase'
import '../src/index.css'

/**
 * Admin → Facturación → «Producto fiscal — Tasa 0%», con el producto de pan
 * hoy en EXENTO (lo que la casa quiere cambiar) y el resultado tras ponerlo en
 * Tasa 0%. Datos de ejemplo; en producción sale de ContaDigital.
 *
 *     cd apps/admin && pnpm dev → /mirar/producto-fiscal.html
 */

const EXENTO: ProductoFiscal = {
  ok: true, accion: 'leer', id: 45977,
  fiscal: {
    ClaveSat: '50181900',
    ObjetoImpuesto: '01 - No objeto de impuesto',
    Exento: true,
    TasaCero: false,
    PorcentajeIVA: 0,
  },
}

const CORREGIDO: ProductoFiscal = {
  ok: true, accion: 'tasa_cero', id: 45977, mismoId: true,
  aviso: 'Producto actualizado a Tasa 0%. La próxima factura sale a tasa 0% (las ya timbradas no cambian).',
  antes: { ObjetoImpuesto: '01 - No objeto de impuesto', Exento: true, TasaCero: false },
  fiscal: {
    ClaveSat: '50181900',
    ObjetoImpuesto: '02 - Sí objeto de impuesto',
    Exento: false,
    TasaCero: true,
    PorcentajeIVA: 0,
  },
}

createRoot(document.getElementById('root')!).render(
  <div className="min-h-screen bg-sa-cream-paper p-6">
    <div className="max-w-3xl mx-auto">
      <ProductoFiscalTasaCero
        alRevisar={async () => EXENTO}
        alPoner={async () => CORREGIDO}
      />
    </div>
  </div>,
)
