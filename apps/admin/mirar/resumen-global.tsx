import { createRoot } from 'react-dom/client'
import ResumenGlobalPeriodo from '../src/pages/ResumenGlobalPeriodo'
import type { ResumenGlobal, FolioConciliacion, ResumenBanco } from '@lily/supabase'
import '../src/index.css'

const RESUMEN: ResumenGlobal = { folios_periodo: 208, total_ventas: 71595, total_facturado: 725, total_global: 70870 }
const BANCO: ResumenBanco[] = [
  { metodo: 'tarjeta', ventas: 69525, facturado: 725, para_global: 68800 },
  { metodo: 'inbursa', ventas: 1050, facturado: 0, para_global: 1050 },
  { metodo: 'transferencia', ventas: 1020, facturado: 0, para_global: 1020 },
]
const FEI: FolioConciliacion[] = [
  { folio: 2189, fecha: '2026-12-09', hora: '12:45 p.m.', canal: 'pos', total: 725, total_tarjeta: 725, metodos: 'tarjeta', estado: 'fei' },
]

createRoot(document.getElementById('root')!).render(
  <div style={{ maxWidth: 1000, margin: '0 auto', padding: 16 }}>
    <div style={{ background: '#fff', borderRadius: 16, padding: 20, boxShadow: '0 1px 2px rgba(0,0,0,.05)' }}>
      <ResumenGlobalPeriodo
        desde="2026-12-07" hasta="2026-12-11"
        fuenteResumen={async () => RESUMEN}
        fuenteFolios={async () => FEI}
        fuenteBanco={async () => BANCO}
      />
    </div>
  </div>,
)
