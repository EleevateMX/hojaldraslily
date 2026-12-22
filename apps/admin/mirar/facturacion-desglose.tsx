/**
 * Admin → Facturación → «Desglose por método», con datos de la 1ª quincena de
 * diciembre (lo que la contadora va a revisar primero, el efectivo).
 *
 *     cd apps/admin && pnpm dev
 *     →   http://localhost:5185/mirar/facturacion-desglose.html
 *
 * Lo que importa de este arnés: que se lea de un vistazo cuánto entró por cada
 * forma de pago, el rango de folios de cada método y del periodo completo, y el
 * botón «Timbrar este importe →» (que en la pantalla real lleva al Monto manual
 * con todo puesto; aquí solo avisa con un alert para verlo).
 */
import { createRoot } from 'react-dom/client'
import FacturacionDesglose from '../src/pages/FacturacionDesglose'
import type { DesgloseMetodo, CoberturaPeriodo, FolioConPago } from '@lily/supabase'
import '../src/index.css'

// Un folio mixto de ejemplo, para ver el buscador: pagó parte efectivo y parte
// terminal.
const FOLIOS: Record<number, FolioConPago> = {
  2572: {
    folio: 2572, fecha: '2026-12-15', hora: '01:38 PM', canal: 'pos', total: 438, estado: 'pagada', cancelada: false,
    partes: [
      { metodo: 'efectivo', importe: 200 },
      { metodo: 'tarjeta', importe: 238 },
    ],
  },
}

const DESGLOSE: DesgloseMetodo[] = [
  { metodo: 'tarjeta', notas: 203, importe: 66530, primera_nota: 1857, ultima_nota: 2147 },
  { metodo: 'efectivo', notas: 87, importe: 37620, primera_nota: 1856, ultima_nota: 2143 },
  { metodo: 'inbursa', notas: 2, importe: 1050, primera_nota: 1864, ultima_nota: 1877 },
  { metodo: 'transferencia', notas: 1, importe: 1020, primera_nota: 2090, ultima_nota: 2090 },
]

const COBERTURA: CoberturaPeriodo = {
  primera_nota: 1856, ultima_nota: 2147, notas: 292, total: 106220, ya_amparadas: 0, ya_nominadas: 0,
}

createRoot(document.getElementById('root')!).render(
  <div className="min-h-screen bg-sa-cream-paper p-6">
    <div className="max-w-5xl mx-auto">
      <h1 className="font-display text-2xl text-sa-green-ink mb-4">Facturación · Desglose por método</h1>
      <FacturacionDesglose
        fuente={async () => DESGLOSE}
        fuenteCobertura={async () => COBERTURA}
        fuenteFolio={async (f) => FOLIOS[f] ?? null}
        alTimbrarManual={(a) => alert(`Al Monto manual: ${a.etiqueta} ${a.desde}→${a.hasta} = $${a.total}`)}
      />
    </div>
  </div>,
)
