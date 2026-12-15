/**
 * La mesa de producción rediseñada (15/12/26), con una mañana ocupada.
 *
 *     cd apps/produccion && pnpm dev
 *     →   http://localhost:5173/mirar/produccion.html
 *
 * Desde este contenedor el navegador no alcanza Supabase, y los defectos de
 * esta pantalla no se ven leyendo el código: se ven abriéndola y tocándola.
 *
 * Por eso aquí hay una mesa de media mañana: una orden que se pasó de su hora,
 * la de las 12 a medio armar, moldes de 48 y de 24 del mismo sabor (separados,
 * como pidió la casa), un renglón de **piezas** —las roscas— que no sale de
 * molde, uno ya terminado (que baja al cajón de «Terminados»), y una orden de
 * mañana que todavía no debe aparecer.
 */
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { Mesa, Pantalla, Hecho } from '../src/vista'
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

// Hoy es martes 20 de octubre, a media mañana.
const hoy = new Date('2026-10-20T10:30:00')

const inicio: OrdenDeProduccion[] = [
  // Se pasó de las 10: sube arriba, en carmín.
  orden(814, '2026-10-20', [it('Fiesta', { moldes: 5, armados: 1, enHorno: 1 })], '10:00'),
  // Para las 12: Jamón y Queso en 48 y en 24 (dos tarjetas separadas) + roscas por pieza.
  orden(815, '2026-10-20', [
    it('Jamón y Queso', { moldes: 7, armados: 2, enHorno: 1, horneados: 1 }),
    it('Jamón y Queso', { moldes: 3, armados: 0, molde: 24 }),
    it('Rosca de Queso Philadelphia', { moldes: 20, unidad: 'pieza', molde: null, armados: 8, enHorno: 8 }),
  ], '12:00'),
  // Sin hora.
  orden(816, '2026-10-20', [it('Pasta de Guayaba', { moldes: 2, armados: 0 })]),
  // Ya terminado de armar: no va en la lista, baja al cajón de «Terminados».
  orden(817, '2026-10-20', [it('Hawaiana', { moldes: 3, armados: 3, horneados: 2, molde: 24 })]),
  // De mañana: todavía no debe aparecer.
  orden(818, '2026-10-21', [it('Fiesta', { moldes: 9, armados: 0 })], '10:00'),
]

/** La mesa con los botones vivos: armarMoldes en memoria (set del total). */
function MesaDePrueba() {
  const [ordenes, setOrdenes] = useState(inicio)
  const [masas, setMasas] = useState<number | null>(5)
  const [hecho, setHecho] = useState<string | null>(null)

  function marcar(item: ItemDeProduccion, total: number) {
    setOrdenes((os) =>
      os.map((o) => ({
        ...o,
        items: o.items.map((i) => (i.id === item.id ? { ...i, armados: total } : i)),
      })),
    )
    setHecho(`${item.sabor}: van ${total} de ${item.moldes}`)
  }

  return (
    <Pantalla empleado={{ nombre: 'Producción' }} ahora={hoy} error={null} onSalir={() => {}}>
      <Mesa ordenes={ordenes} masas={masas} ahora={hoy} ocupado={null} onMasas={setMasas} onMarcar={marcar} />
      {hecho && <Hecho texto={hecho} />}
    </Pantalla>
  )
}

createRoot(document.getElementById('root')!).render(<MesaDePrueba />)
