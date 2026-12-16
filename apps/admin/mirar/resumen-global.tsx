import { createRoot } from 'react-dom/client'
import ResumenGlobalPeriodo from '../src/pages/ResumenGlobalPeriodo'
import type { ResumenGlobal, FolioConciliacion, ResumenBanco } from '@lily/supabase'
import '../src/index.css'

// Datos reales del periodo 7–11 dic: tarjeta, Inbursa y transferencia ya
// timbrados; el EFECTIVO ($35,640, 72 folios) es lo único por timbrar. El banco
// activo es «efectivo» para ver su renglón resaltado («se va a timbrar»).
const RESUMEN: ResumenGlobal = { folios_periodo: 279, total_ventas: 107235, total_facturado: 71595, total_global: 35640 }
const BANCO: ResumenBanco[] = [
  { metodo: 'tarjeta', ventas: 69525, facturado: 69525, para_global: 0 },
  { metodo: 'inbursa', ventas: 1050, facturado: 1050, para_global: 0 },
  { metodo: 'transferencia', ventas: 1020, facturado: 1020, para_global: 0 },
  { metodo: 'efectivo', ventas: 35640, facturado: 0, para_global: 35640 },
]
const FEI: FolioConciliacion[] = []

createRoot(document.getElementById('root')!).render(
  <div style={{ maxWidth: 1000, margin: '0 auto', padding: 16 }}>
    <div style={{ background: '#fff', borderRadius: 16, padding: 20, boxShadow: '0 1px 2px rgba(0,0,0,.05)' }}>
      <ResumenGlobalPeriodo
        desde="2026-12-07" hasta="2026-12-11"
        bancoActivo="efectivo"
        fuenteResumen={async () => RESUMEN}
        fuenteFolios={async () => FEI}
        fuenteBanco={async () => BANCO}
      />
    </div>
  </div>,
)
