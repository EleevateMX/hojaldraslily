/**
 * La mesa de empaque, a media mañana.
 *
 *     cd apps/empaque && pnpm dev
 *     →   http://localhost:5189/mirar/empaque.html
 *
 * Hace falta un `.env` (aunque aquí nadie consulta) porque `@lily/supabase`
 * se resuelve igual que en la app. Con valores de relleno alcanza.
 *
 * Están los casos que cambian cómo se ve el tablero: una hora ya cerrada, la
 * que sigue a medio empacar, un encargo esperando pan, uno de viaje, uno con
 * hora y media (10:30 en la columna de las 10), uno de ayer que se quedó, uno
 * sin hora, lo de mañana temprano y lo de otros días.
 */
import { createRoot } from 'react-dom/client'
import { Tablero, Pantalla, ComoVaProduccion, columnasDeEmpaque, esDeHoy } from '../src/vista'
import type { Encargo, ItemDeProduccion, OrdenDeProduccion } from '@lily/supabase'
import '../src/index.css'

// Hoy es lunes 14 de diciembre, 11:40 de la mañana.
const ahora = new Date('2026-12-14T11:40:00')
const HOY = '2026-12-14'

let ne = 0
const enc = (
  cliente: string,
  hora: string | null,
  items: [string, number][],
  p: Partial<Encargo> = {},
): Encargo => ({
  id: 'e' + ++ne,
  folio: 180 + ne,
  cliente,
  telefono: null,
  fecha_entrega: HOY,
  hora_entrega: hora,
  estado: 'apartado',
  anticipo: 0,
  para_viaje: false,
  nota: null,
  creado_por: null,
  created_at: String(ne),
  empacado_at: null,
  empacado_por: null,
  items: items.map(([producto, cantidad], i) => ({
    id: `i${ne}-${i}`,
    producto_id: producto,
    producto,
    cantidad,
    precio_unitario: 0,
    imagen_url: null,
  })),
  total: 0,
  piezas: items.reduce((s, [, n]) => s + n, 0),
  ...p,
})

const listo = { empacado_at: `${HOY}T09:00:00`, empacado_por: 'Lupita' }

const encargos: Encargo[] = [
  enc('Pedro Salas', '17:00', [['Jamón y Queso · Grande · 48 cuadros', 1]], { fecha_entrega: '2026-12-13' }),
  enc('Beatriz Navarrete', '10:00', [['Jamón y Queso · Chica · 24 cuadros', 1]], listo),
  enc('Ana López', '10:30', [['Hawaiana · Chica · 24 cuadros', 2]], listo),
  enc('Familia Ruiz', '10:00', [['Fiesta · Mini · 12 cuadros', 3]], listo),
  enc('Mauricio Vargas', '12:00', [['Jamón y Queso · Grande · 48 cuadros', 4], ['Hawaiana · Chica · 24 cuadros', 2]], {
    para_viaje: true,
  }),
  enc('Laura Méndez', '12:00', [['Jamón y Queso · Grande · 48 cuadros', 2], ['Fiesta · Chica · 24 cuadros', 1]], {
    nota: 'Partir en cuadros chicos',
  }),
  enc('Carlos Ortiz', '12:30', [['Hawaiana · Grande · 48 cuadros', 1]], listo),
  enc('Sofía Hernández', '14:00', [['Hawaiana · Grande · 48 cuadros', 3]]),
  enc('Oficina Telmex', '14:00', [['Rosca de Anís', 12]]),
  enc('Rocío Pérez', '17:30', [['Fiesta · Grande · 48 cuadros', 2]]),
  enc('Don Julio', 'por la tarde', [['Hawaiana · Chica · 24 cuadros', 1]]),
  enc('Hotel Real', '8:00', [['Jamón y Queso · Chica · 24 cuadros', 4]], { fecha_entrega: '2026-12-15' }),
  enc('Boda Martínez', '13:00', [['Fiesta · Grande · 48 cuadros', 10]], { fecha_entrega: '2026-12-19' }),
  enc('Colegio Vista', '9:00', [['Jamón y Queso · Mini · 12 cuadros', 30]], { fecha_entrega: '2026-12-17' }),
]

let n = 0
const it = (sabor: string, horneados: number, armados = 4, enHorno = 0): ItemDeProduccion => ({
  id: String(++n),
  sabor,
  imagen_url: null,
  moldes: 4,
  unidad: 'molde',
  molde: 48,
  armados,
  enHorno,
  horneados,
  masas: null,
  terminado_por: null,
})

// Ya salió Jamón y Queso y Hawaiana; Fiesta y la Rosca de Anís siguen sin salir.
const ordenes: OrdenDeProduccion[] = [
  {
    id: 'o1',
    folio: 42,
    fecha: HOY,
    estado: 'en_horno',
    nota: null,
    hora_objetivo: '11:00',
    creada_por: null,
    created_at: '',
    items: [it('Jamón y Queso', 3), it('Hawaiana', 2), it('Fiesta', 0, 2, 0), it('Rosca de Anís', 0, 0, 0)],
  },
]

const deHoy = columnasDeEmpaque(encargos, ahora).filter(esDeHoy).flatMap((c) => c.encargos)
const listos = deHoy.filter((e) => e.empacado_at).length

createRoot(document.getElementById('root')!).render(
  <Pantalla
    empleado={{ nombre: 'Empaque' }}
    ahora={ahora}
    faltan={deHoy.length - listos}
    listos={listos}
    total={deHoy.length}
    error={null}
    onSalir={() => {}}
    franja={<ComoVaProduccion ordenes={ordenes} ahora={ahora} />}
  >
    <Tablero encargos={encargos} ordenes={ordenes} ahora={ahora} ocupado={null} onEmpacar={() => {}} />
  </Pantalla>,
)
