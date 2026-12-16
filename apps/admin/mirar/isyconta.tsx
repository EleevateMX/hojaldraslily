import { createRoot } from 'react-dom/client'
import Isyconta from '../src/pages/Isyconta'
import type { EstadoContaDigital, SondaCfdis } from '@lily/supabase'
import '../src/index.css'

/**
 * Admin → Isyconta: el tablero de ContaDigital para KALALEV HOLDING. Datos de
 * ejemplo (en producción salen de la Edge Function `contadigital-cuenta`), con
 * el producto de pan ya en Tasa 0% y unos clientes dados de alta.
 *
 *     cd apps/admin && pnpm dev → /mirar/isyconta.html
 */

const ESTADO: EstadoContaDigital = {
  ok: true,
  ambiente: 'pro',
  emisor: { id: 2274, rfc: 'KHO2506056F0', nombre: 'KALALEV HOLDING', cp: '97148', creditos: 487 },
  series: [{ id: 550, descripcion: 'FACTURA' }],
  serie: 'FACTURA',
  catalogos: { Series: 1, FormasDePago: 22, Usos: 24, Regimenes: 18, Productos: 3, Unidades: 12 },
  producto: {
    id: 45977,
    claveSat: '50181900',
    descripcion: 'Pan, galletas y pastelitos dulces',
    tasaCero: true,
    fiscal: { ClaveSat: '50181900', ClaveSatUnidad: 'H87', ObjetoImpuesto: '02', Exento: false, TasaCero: true, PorcentajeIVA: 0 },
  },
  clientes: [
    { id: 46392, rfc: 'XAXX010101000', razonSocial: 'PÚBLICO EN GENERAL', regimenFiscal: '616', usoCFDI: 'S01', cp: '97148' },
    { id: 46401, rfc: 'CSE1234567X0', razonSocial: 'CÁMARA DE SENADORES', regimenFiscal: '603', usoCFDI: 'G03', cp: '06030' },
    { id: 46402, rfc: 'CRM1234567X0', razonSocial: 'CRUZ ROJA MEXICANA', regimenFiscal: '603', usoCFDI: 'G03', cp: '97000' },
    { id: 46403, rfc: 'CYA1234567X0', razonSocial: 'COLEGIO YUCATECO DE ARQUITECTOS', regimenFiscal: '603', usoCFDI: 'G03', cp: '97100' },
  ],
}

// La sonda realista: la API no documenta el listado de CFDI, así que lo normal
// es que ninguna ruta conteste una lista.
const SONDA: SondaCfdis = {
  ok: true,
  disponible: false,
  ruta: null,
  total: 0,
  muestra: [],
  intentos: [
    { ruta: '/cfdi.json/2274', resultado: 'HTTP 405' },
    { ruta: '/cfdis.json/2274', resultado: 'HTTP 404' },
    { ruta: '/cfdi/listar.json/2274', resultado: 'HTTP 404' },
    { ruta: '/cfdi/consultar.json/2274', resultado: 'Codigo 3: Ruta no válida' },
    { ruta: '/comprobantes.json/2274', resultado: 'HTTP 404' },
  ],
}

createRoot(document.getElementById('root')!).render(
  <div className="min-h-screen bg-sa-cream-paper p-6">
    <div className="max-w-5xl mx-auto">
      <Isyconta fuente={async () => ESTADO} fuenteCfdis={async () => SONDA} />
    </div>
  </div>,
)
