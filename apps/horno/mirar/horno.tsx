/**
 * El monitor del Horno (rediseño 15/12), a media mañana.
 *
 *     cd apps/horno && pnpm dev
 *     →   http://localhost:5173/mirar/horno.html
 *
 * Solo de vista: lo que Producción está haciendo, con su hora, y una repisa de
 * lo ya listo. Sin botones. Una orden se pasó de su hora (va en carmín), otra
 * va a tiempo, un renglón por pieza (roscas), y una terminada en la repisa.
 */
import { createRoot } from 'react-dom/client'
import { Monitor, Pantalla, loQueSeHace } from '../src/vista'
import type { ItemDeProduccion, OrdenDeProduccion } from '@lily/supabase'
import '../src/index.css'

let n = 0
const it = (sabor: string, p: Partial<ItemDeProduccion> = {}): ItemDeProduccion => ({
  id: String(++n),
  sabor,
  imagen_url: null,
  moldes: 4,
  unidad: 'molde',
  molde: 48,
  armados: 0,
  enHorno: 0,
  horneados: 0,
  masas: null,
  terminado_por: null,
  ...p,
})

const orden = (folio: number, fecha: string, items: ItemDeProduccion[], hora?: string): OrdenDeProduccion => ({
  id: 'o' + folio,
  folio,
  fecha,
  estado: 'en_proceso',
  nota: null,
  hora_objetivo: hora ?? null,
  creada_por: 'Gerencia',
  created_at: '',
  items,
})

const hoy = new Date('2026-10-20T10:30:00')

const ordenes: OrdenDeProduccion[] = [
  orden(814, '2026-10-20', [it('Fiesta', { moldes: 5, armados: 1 })], '10:00'),
  orden(815, '2026-10-20', [
    it('Jamón y Queso', { moldes: 7, armados: 2 }),
    it('Jamón y Queso', { moldes: 3, armados: 0, molde: 24 }),
    it('Rosca de Queso Philadelphia', { moldes: 20, unidad: 'pieza', molde: null, armados: 8 }),
  ], '12:00'),
  orden(816, '2026-10-20', [it('Pasta de Guayaba', { moldes: 2, armados: 0 })]),
  // Ya terminada: baja a la repisa «ya listo hoy».
  orden(817, '2026-10-20', [it('Hawaiana', { moldes: 3, armados: 3, molde: 24 })]),
]

createRoot(document.getElementById('root')!).render(
  <Pantalla empleado={{ nombre: 'Horno' }} ahora={hoy} haciendo={loQueSeHace(ordenes, hoy).length} error={null} onSalir={() => {}}>
    <Monitor ordenes={ordenes} ahora={hoy} />
  </Pantalla>,
)
