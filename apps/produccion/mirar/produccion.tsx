/**
 * La mesa de producción, con una mañana ocupada.
 *
 *     cd apps/produccion && pnpm dev
 *     →   http://localhost:5173/mirar/produccion.html
 *
 * Desde este contenedor el navegador no alcanza Supabase, y los defectos de
 * esta pantalla no se ven leyendo el código: la foto que nunca se pintó, el
 * «3 moldes de 48 · 3 moldes», la franja urgente en un lila que se ve gris.
 * Todos salieron de abrirla y mirarla.
 *
 * Por eso aquí hay una mesa de media mañana y no una lista limpia: una orden
 * que se quedó de ayer, la de hoy a medio armar, una de mañana sin empezar,
 * renglones con masas apuntadas y sin apuntar, moldes de 48 y de 24 en la
 * misma orden, y un renglón de **piezas** —las roscas— que no sale de ningún
 * molde.
 */
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { Mesa, Pantalla, Hecho, type PanDelCatalogo } from '../src/vista'
import {
  llaveDeSabor,
  NOTA_DE_LA_MESA,
  type ItemDeProduccion,
  type OrdenDeProduccion,
  type Encargo,
  type Molde,
} from '@lily/supabase'
import '../src/index.css'

/** Un encargo de hoy, con lo justo para sumarlo por hora. */
let ne = 0
const enc = (hora: string | null, items: [string, number][], p: Partial<Encargo> = {}): Encargo => ({
  id: 'e' + ++ne,
  folio: 100 + ne,
  cliente: 'Cliente ' + ne,
  telefono: null,
  fecha_entrega: '2026-10-20',
  hora_entrega: hora,
  estado: 'apartado',
  anticipo: 0,
  para_viaje: false,
  nota: null,
  creado_por: null,
  created_at: '',
  empacado_at: null,
  empacado_por: null,
  items: items.map(([producto, cantidad], i) => ({
    id: `i${ne}-${i}`, producto_id: producto, producto, cantidad, precio_unitario: 0, imagen_url: null,
  })),
  total: 0,
  piezas: items.reduce((s, [, n]) => s + n, 0),
  ...p,
})

const encargos: Encargo[] = [
  enc('11:30', [['Jamón y Queso · Chica · 24 cuadros', 6], ['Fiesta · Mini · 12 cuadros', 2]]),
  enc('12:00', [['Jamón y Queso · Chica · 24 cuadros', 4], ['Fiesta · Mini · 12 cuadros', 3]]),
  enc('14:00', [['Pasta de Guayaba · Grande · 48 cuadros', 2], ['Rosca de Queso Philadelphia', 10]]),
  enc('6 pm', [['Hawaiana · Chica · 24 cuadros', 3]]),
  enc(null, [['Trenza Suiza', 2]]),
  // Ya empacado: no le toca a esta mesa, no se suma.
  enc('12:00', [['Fiesta · Grande · 48 cuadros', 9]], { empacado_at: '2026-10-20T09:00:00' }),
  // De mañana: tampoco.
  enc('10:00', [['Fiesta · Grande · 48 cuadros', 9]], { fecha_entrega: '2026-10-21' }),
]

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

const orden = (
  folio: number,
  fecha: string,
  items: ItemDeProduccion[],
  nota?: string,
  hora?: string,
): OrdenDeProduccion => ({
  id: 'o' + folio,
  folio,
  fecha,
  estado: 'en_proceso',
  nota: nota ?? null,
  hora_objetivo: hora ?? null,
  creada_por: 'Gerencia',
  created_at: '',
  items,
})

// Hoy es martes 20 de octubre, a media mañana.
const hoy = new Date('2026-10-20T10:30:00')

const inicio: OrdenDeProduccion[] = [
  // Gerencia pidió Jamón y Queso para las 12: tiene que subir arriba.
  orden(815, '2026-10-20', [
    it('Jamón y Queso', { moldes: 6, armados: 2, enHorno: 1, horneados: 1 }),
    it('Rosca de Queso Philadelphia', { moldes: 20, unidad: 'pieza', molde: null, armados: 8, enHorno: 8 }),
  ], 'Para el encargo de las 2', '12:00'),
  // Lo que la mesa hizo por su cuenta hoy.
  orden(816, '2026-10-20', [it('Fiesta', { moldes: 3, armados: 3, horneados: 2 })], NOTA_DE_LA_MESA),
]

const catalogo: PanDelCatalogo[] = [
  ['Cóctel', 'Menú del día'], ['Daysi, Jamón y Jalapeño', 'Menú del día'], ['Fiesta', 'Menú del día'],
  ['Hawaiana', 'Menú del día'], ['Jamón y Queso', 'Menú del día'], ['Pasta de Guayaba', 'Menú del día'],
  ['Lomo', 'Por encargo'], ['Nutella', 'Por encargo'], ['Queso de Bola', 'Por encargo'],
].map(([sabor, categoria]) => ({ sabor, categoria, imagen_url: null }))

/**
 * La mesa con los botones vivos: hace en memoria lo mismo que
 * `fn_mesa_hice_molde` y `fn_mesa_quitar_molde` hacen en la base, para poder
 * tocarla y ver cómo cambia.
 */
function MesaDePrueba() {
  const [ordenes, setOrdenes] = useState(inicio)
  const [masas, setMasas] = useState(new Map([[llaveDeSabor('Fiesta'), 4], [llaveDeSabor('Jamón y Queso'), 1]]))
  const [hecho, setHecho] = useState<string | null>(null)

  const cambiarMasas = (sabor: string, f: (n: number) => number) =>
    setMasas((m) => {
      const k = llaveDeSabor(sabor)
      if (!m.has(k)) return m
      return new Map(m).set(k, Math.max(0, f(m.get(k)!)))
    })

  function hice(sabor: string, molde: Molde) {
    const k = llaveDeSabor(sabor)
    setOrdenes((os) => {
      const copia = structuredClone(os)
      const pedido = copia
        .filter((o) => o.nota !== NOTA_DE_LA_MESA)
        .flatMap((o) => o.items)
        .find((i) => llaveDeSabor(i.sabor) === k && i.unidad === 'molde' && i.moldes > i.armados)
      if (pedido) pedido.armados += 1
      else {
        let mesa = copia.find((o) => o.nota === NOTA_DE_LA_MESA)
        if (!mesa) copia.push((mesa = orden(900, '2026-10-20', [], NOTA_DE_LA_MESA)))
        const i = mesa.items.find((x) => llaveDeSabor(x.sabor) === k && x.molde === molde)
        if (i) {
          i.moldes += 1
          i.armados += 1
        } else mesa.items.push(it(sabor, { moldes: 1, armados: 1, molde }))
      }
      return copia
    })
    cambiarMasas(sabor, (n) => n - 1)
    setHecho(`${sabor}: +1 molde de ${molde}`)
  }

  function quitar(sabor: string) {
    const k = llaveDeSabor(sabor)
    setOrdenes((os) => {
      const copia = structuredClone(os)
      for (const o of [...copia].reverse()) {
        const i = o.items.find((x) => llaveDeSabor(x.sabor) === k && x.armados > x.enHorno + x.horneados)
        if (i) {
          i.armados -= 1
          if (o.nota === NOTA_DE_LA_MESA) i.moldes -= 1
          break
        }
      }
      return copia
    })
    cambiarMasas(sabor, (n) => n + 1)
    setHecho(`${sabor}: se quitó 1 molde`)
  }

  return (
    <Pantalla empleado={{ nombre: 'Producción' }} ordenes={ordenes} masas={masas} ahora={hoy} error={null} onSalir={() => {}}>
      <Mesa
        catalogo={catalogo}
        ordenes={ordenes}
        masas={masas}
        encargos={encargos}
        ahora={hoy}
        ocupado={null}
        onMasas={(sabor, n) =>
          setMasas((m) => {
            const c = new Map(m)
            if (n === null) c.delete(llaveDeSabor(sabor))
            else c.set(llaveDeSabor(sabor), n)
            return c
          })
        }
        onHice={hice}
        onQuitar={quitar}
        onMarcarPieza={() => {}}
      />
      {hecho && <Hecho texto={hecho} />}
    </Pantalla>
  )
}

createRoot(document.getElementById('root')!).render(<MesaDePrueba />)