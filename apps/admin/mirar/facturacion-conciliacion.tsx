import { createRoot } from 'react-dom/client'
import FacturacionConciliacion from '../src/pages/FacturacionConciliacion'
import type { FolioConciliacion } from '@lily/supabase'
import '../src/index.css'

// Datos de una tienda real (9-dic), con los cuatro estados a la vista.
const FOLIOS: FolioConciliacion[] = [
  { folio: 2170, fecha: '2026-12-09', hora: '09:34 a.m.', canal: 'pos', total: 310, total_tarjeta: 310, metodos: 'tarjeta', estado: 'global' },
  { folio: 2171, fecha: '2026-12-09', hora: '09:37 a.m.', canal: 'pos', total: 915, total_tarjeta: 915, metodos: 'tarjeta', estado: 'sin_facturar' },
  { folio: 2173, fecha: '2026-12-09', hora: '09:42 a.m.', canal: 'pos', total: 160, total_tarjeta: 0, metodos: 'efectivo', estado: 'sin_facturar' },
  { folio: 2179, fecha: '2026-12-09', hora: '10:29 a.m.', canal: 'pos', total: 1190, total_tarjeta: 0, metodos: 'efectivo', estado: 'sin_facturar' },
  { folio: 2183, fecha: '2026-12-09', hora: '12:20 p.m.', canal: 'pos', total: 920, total_tarjeta: 920, metodos: 'tarjeta', estado: 'sin_facturar' },
  { folio: 2186, fecha: '2026-12-09', hora: '12:30 p.m.', canal: 'pos', total: 1080, total_tarjeta: 580, metodos: 'efectivo, tarjeta', estado: 'sin_facturar' },
  { folio: 2189, fecha: '2026-12-09', hora: '12:45 p.m.', canal: 'pos', total: 725, total_tarjeta: 725, metodos: 'tarjeta', estado: 'fei' },
  { folio: 2192, fecha: '2026-12-09', hora: '01:25 p.m.', canal: 'pos', total: 1200, total_tarjeta: 0, metodos: 'efectivo', estado: 'nominativa' },
]

createRoot(document.getElementById('root')!).render(
  <div style={{ maxWidth: 1100, margin: '0 auto', padding: 16 }}>
    <FacturacionConciliacion fuente={async () => FOLIOS} />
  </div>,
)
