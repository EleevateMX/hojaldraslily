import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  faltaPara,
  precioEnCanal,
  seVendeEnCanal,
  minutosDeHora,
  horaEn12h,
  loQueHayQueEmpacar,
  encargosPorDia,
  encargosPorHora,
  suscribirProduccion,
  type Encargo,
} from './produccion'
import type { ClienteLily } from '../client'

describe('faltaPara', () => {
  const ahora = new Date('2026-08-27T10:00:00Z')
  const enMinutos = (m: number) => new Date(ahora.getTime() + m * 60000).toISOString()

  it('dice cuánto falta en minutos', () => {
    expect(faltaPara(enMinutos(25), ahora).texto).toBe('en 25 min')
  })

  it('pasa a horas cuando falta más de una', () => {
    expect(faltaPara(enMinutos(95), ahora).texto).toBe('en 1 h 35 min')
  })

  it('avisa cuando ya se pasó, y no lo disfraza de "en -5 min"', () => {
    const r = faltaPara(enMinutos(-5), ahora)
    expect(r.texto).toBe('5 min tarde')
    expect(r.tarde).toBe(true)
  })

  it('lo que se pasó mucho también se lee en horas', () => {
    expect(faltaPara(enMinutos(-75), ahora).texto).toBe('1 h 15 min tarde')
  })

  it('justo a tiempo no es "tarde"', () => {
    const r = faltaPara(enMinutos(0), ahora)
    expect(r.texto).toBe('ya mero')
    expect(r.tarde).toBe(false)
  })
})

describe('precios por canal', () => {
  const guayaba12 = { id: 'g12', precio: 225 }
  const guayaba24 = { id: 'g24', precio: 440 }
  const trenza = { id: 'tz', precio: 160 }

  // Tal como quedó la lista de precios de la casa: la guayaba de 12 sube en
  // Rappi, la de 24 y la trenza traen "X" (no van en la plataforma), y lo que
  // no tiene renglón se cobra igual que en mostrador.
  const precios = {
    g12: { rappi: { precio: 290, disponible: true } },
    g24: { rappi: { precio: 0, disponible: false } },
    tz: { rappi: { precio: 0, disponible: false } },
  }

  it('en Rappi cobra el precio de Rappi', () => {
    expect(precioEnCanal(guayaba12, 'rappi', precios)).toBe(290)
  })

  it('en mostrador cobra el de mostrador, aunque tenga precio de Rappi', () => {
    expect(precioEnCanal(guayaba12, 'pos', precios)).toBe(225)
  })

  it('lo que no tiene renglón vale lo mismo en los dos lados', () => {
    expect(precioEnCanal({ id: 'otro', precio: 60 }, 'rappi', precios)).toBe(60)
  })

  // La trampa: la marca de "no se vende aquí" guarda precio 0. Si se devolviera
  // tal cual, la caja ofrecería una trenza de $160 en cero.
  it('una "X" nunca se convierte en un precio de cero', () => {
    expect(precioEnCanal(trenza, 'rappi', precios)).toBe(160)
    expect(precioEnCanal(guayaba24, 'rappi', precios)).toBe(440)
  })

  it('en Rappi esconde lo que trae "X", y en mostrador lo deja', () => {
    expect(seVendeEnCanal(guayaba24, 'rappi', precios)).toBe(false)
    expect(seVendeEnCanal(guayaba24, 'pos', precios)).toBe(true)
  })

  it('sin renglón, se vende: la ausencia no es una prohibición', () => {
    expect(seVendeEnCanal({ id: 'otro' }, 'rappi', precios)).toBe(true)
  })
})

describe('horaEn12h', () => {
  it('pinta la hora en 12 horas con a.m./p.m.', () => {
    expect(horaEn12h('10:00')).toBe('10:00 a.m.')
    expect(horaEn12h('14:30')).toBe('2:30 p.m.')
    expect(horaEn12h('6 pm')).toBe('6:00 p.m.')
  })

  it('el reloj de 12 no tiene hora cero', () => {
    expect(horaEn12h('00:15')).toBe('12:15 a.m.')
    expect(horaEn12h('12:00')).toBe('12:00 p.m.')
  })

  it('a lo que no se entiende no le inventa una hora', () => {
    // Se devuelve tal cual lo escribieron. Pintar «por la tarde» como
    // «12:00 p.m.» seria poner en pantalla una hora que nadie tecleo.
    expect(horaEn12h('por la tarde')).toBe('por la tarde')
    expect(horaEn12h(null)).toBe('')
    expect(horaEn12h('  ')).toBe('')
  })
})

describe('minutosDeHora', () => {
  // `hora_entrega` es texto libre: la caja lo teclea a mano. Estas son las
  // formas que de verdad se escriben en un mostrador.
  it('lee la hora escrita como toca', () => {
    expect(minutosDeHora('10:00')).toBe(600)
    expect(minutosDeHora('9:30')).toBe(570)
  })

  it('entiende la tarde', () => {
    expect(minutosDeHora('6 pm')).toBe(18 * 60)
    expect(minutosDeHora('1:30 p.m.')).toBe(13 * 60 + 30)
    expect(minutosDeHora('7 de la tarde')).toBe(19 * 60)
  })

  it('no le inventa doce horas a un número pelón', () => {
    // «6» son las 6. Si el negocio quiere las seis de la tarde lo escribe.
    expect(minutosDeHora('6')).toBe(6 * 60)
  })

  it('las 12 de la mañana son la medianoche', () => {
    expect(minutosDeHora('12 am')).toBe(0)
  })

  it('lo que no se puede leer se queda sin hora, no se adivina', () => {
    expect(minutosDeHora('por la tarde')).toBe(null)
    expect(minutosDeHora('')).toBe(null)
    expect(minutosDeHora(null)).toBe(null)
    expect(minutosDeHora('99:99')).toBe(null)
  })
})

describe('loQueHayQueEmpacar', () => {
  // Quien empaca no empaca por cliente: empaca por producto. La pregunta que
  // contesta esta función es «¿cuántas Fiesta de 24 corto?», no «¿qué pidió
  // doña Mari?».
  const encargo = (id: string, items: [string, string, number][]): Encargo =>
    ({
      id,
      folio: 1,
      cliente: 'X',
      telefono: null,
      fecha_entrega: null,
      hora_entrega: null,
      estado: 'apartado',
      anticipo: 0,
      nota: null,
      creado_por: null,
      created_at: '',
      empacado_at: null,
      empacado_por: null,
      items: items.map(([pid, nombre, cantidad], n) => ({
        id: `${id}-${n}`,
        producto_id: pid,
        producto: nombre,
        imagen_url: null,
        cantidad,
        precio_unitario: 0,
      })),
      total: 0,
      piezas: items.reduce((s, [, , c]) => s + c, 0),
    }) as Encargo

  it('suma el mismo producto de encargos distintos', () => {
    const r = loQueHayQueEmpacar([
      encargo('a', [['f24', 'Fiesta 24', 2]]),
      encargo('b', [['f24', 'Fiesta 24', 3]]),
    ])
    expect(r).toHaveLength(1)
    expect(r[0].cantidad).toBe(5)
    expect(r[0].encargos).toBe(2)
  })

  it('pone primero lo más numeroso, que es por donde conviene empezar', () => {
    const r = loQueHayQueEmpacar([
      encargo('a', [
        ['g12', 'Guayaba 12', 1],
        ['f24', 'Fiesta 24', 4],
      ]),
    ])
    expect(r.map((x) => x.producto)).toEqual(['Fiesta 24', 'Guayaba 12'])
  })

  it('sin encargos no hay nada que empacar', () => {
    expect(loQueHayQueEmpacar([])).toEqual([])
  })
})

describe('encargosPorDia', () => {
  // Un lunes 20 al mediodía, para que «Hoy» y «Mañana» sean estables.
  const hoy = new Date('2026-10-20T12:00:00')
  const enc = (folio: number, fecha: string | null, hora: string | null = null) =>
    ({ id: String(folio), folio, cliente: 'X', fecha_entrega: fecha, hora_entrega: hora } as never)

  it('parte la cola por día de entrega, en orden', () => {
    const dias = encargosPorDia(
      [enc(3, '2026-10-22'), enc(1, '2026-10-20'), enc(2, '2026-10-21')],
      hoy,
    )
    expect(dias.map((d) => d.fecha)).toEqual(['2026-10-20', '2026-10-21', '2026-10-22'])
  })

  it('rotula con el día, el número y el MES, que es lo que pidió la casa', () => {
    const dias = encargosPorDia([enc(1, '2026-10-20'), enc(2, '2026-10-21'), enc(3, '2026-10-22')], hoy)
    // El mes va siempre: «jueves 22» a secas se confunde entre meses cuando
    // el encargo es para dentro de varias semanas (dic contra ene).
    expect(dias[0].titulo).toBe('Hoy · martes 20 de octubre')
    expect(dias[1].titulo).toBe('Mañana · miércoles 21 de octubre')
    expect(dias[2].titulo).toBe('Jueves 22 de octubre')
  })

  it('lo que se pasó de su día queda marcado', () => {
    const dias = encargosPorDia([enc(1, '2026-10-18'), enc(2, '2026-10-21')], hoy)
    expect(dias[0]).toMatchObject({ vencido: true })
    expect(dias[0].titulo).toContain('Se pasó')
    expect(dias[1].vencido).toBe(false)
  })

  it('los que no traen fecha van al final de todo, no al principio', () => {
    const dias = encargosPorDia([enc(1, null), enc(2, '2026-10-21')], hoy)
    expect(dias.map((d) => d.fecha)).toEqual(['2026-10-21', null])
    expect(dias[1].titulo).toBe('Sin fecha')
  })

  it('dentro del día van por hora, y la hora ilegible al final de SU día', () => {
    const dias = encargosPorDia(
      [enc(1, '2026-10-20', 'por la tarde'), enc(2, '2026-10-20', '6 pm'), enc(3, '2026-10-20', '10:00')],
      hoy,
    )
    expect(dias[0].encargos.map((e) => e.folio)).toEqual([3, 2, 1])
  })

  it('a la misma hora, manda el folio: primero el que se apartó primero', () => {
    const dias = encargosPorDia(
      [enc(9, '2026-10-20', '10:00'), enc(4, '2026-10-20', '10:00')],
      hoy,
    )
    expect(dias[0].encargos.map((e) => e.folio)).toEqual([4, 9])
  })

  it('sin encargos no inventa días', () => {
    expect(encargosPorDia([], hoy)).toEqual([])
  })
})

describe('encargosPorHora', () => {
  const e = (folio: number, hora: string | null): Encargo =>
    ({ folio, hora_entrega: hora }) as Encargo

  it('agrupa por la hora EN PUNTO: 10:00 y 10:30 son el mismo bloque', () => {
    const h = encargosPorHora([e(1, '10:30'), e(2, '10:00'), e(3, '12:00')])
    expect(h.map((b) => b.titulo)).toEqual(['10:00 a.m.', '12:00 p.m.'])
    // Y dentro del bloque, por hora exacta: primero las 10:00.
    expect(h[0].encargos.map((x) => x.folio)).toEqual([2, 1])
  })

  it('la tarde va después de la mañana, no por orden alfabético', () => {
    const h = encargosPorHora([e(1, '6 pm'), e(2, '9:00')])
    expect(h.map((b) => b.titulo)).toEqual(['9:00 a.m.', '6:00 p.m.'])
  })

  // `hora_entrega` es texto libre: a lo que no se entiende no se le inventa
  // una hora, se manda al final en su propio bloque.
  it('lo ilegible va al final y se llama «Sin hora»', () => {
    const h = encargosPorHora([e(1, 'por la tarde'), e(2, '8:00'), e(3, null)])
    expect(h.map((b) => b.titulo)).toEqual(['8:00 a.m.', 'Sin hora'])
    expect(h[1].encargos.map((x) => x.folio)).toEqual([1, 3])
  })
})

describe('encargosPorDia con horas', () => {
  it('la lista plana del día y sus bloques de hora traen lo mismo', () => {
    const e = (folio: number, fecha: string, hora: string | null): Encargo =>
      ({ folio, fecha_entrega: fecha, hora_entrega: hora }) as Encargo
    const hoy = new Date('2026-10-20T11:00:00')
    const dias = encargosPorDia(
      [e(1, '2026-10-20', '6 pm'), e(2, '2026-10-20', '9:00'), e(3, '2026-10-21', '7 am')],
      hoy,
    )
    expect(dias[0].encargos.map((x) => x.folio)).toEqual([2, 1])
    expect(dias[0].horas.flatMap((h) => h.encargos.map((x) => x.folio))).toEqual([2, 1])
    expect(dias[0].horas.map((h) => h.titulo)).toEqual(['9:00 a.m.', '6:00 p.m.'])
  })
})

/**
 * El bug que dejaba el Admin en blanco al abrir Producción (14/12/26).
 *
 * `ElHorno` y `LaMesa` se suscriben los dos en la misma pantalla. Con un
 * canal de nombre fijo, el segundo reusaba el canal YA suscrito del primero y
 * al volver a `.on('postgres_changes', …)` Supabase tiraba «cannot add
 * postgres_changes callbacks after subscribe()», que no se atrapa y deja la
 * pantalla en blanco. Cada suscripción tiene que usar su propio canal.
 */
describe('suscribirProduccion: dos en la misma pantalla no se pisan', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** Un `sb` de pega que imita a Supabase: reusa el canal por nombre y revienta
   *  si le agregas un `.on()` cuando ya está suscrito. */
  function fakeSb() {
    const porTopico = new Map<string, { suscrito: boolean }>()
    const creados: string[] = []
    const sb = {
      channel(topico: string) {
        let c = porTopico.get(topico)
        if (!c) {
          creados.push(topico)
          c = { suscrito: false }
          porTopico.set(topico, c)
        }
        const canal = {
          on() {
            if (c!.suscrito)
              throw new Error(
                'cannot add `postgres_changes` callbacks for realtime:' + topico + ' after `subscribe()`.',
              )
            return canal
          },
          subscribe() {
            c!.suscrito = true
            return canal
          },
          state: 'joined',
        }
        return canal
      },
      removeChannel() {
        return Promise.resolve('ok')
      },
      _creados: creados,
    }
    return sb as unknown as ClienteLily & { _creados: string[] }
  }

  it('el segundo suscriptor no revienta y cada quien tiene su canal', () => {
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: () => {},
      removeEventListener: () => {},
    })
    const sb = fakeSb()

    const off1 = suscribirProduccion(sb, () => {})
    // El SEGUNDO —como `LaMesa` junto a `ElHorno`— no debe tirar la pantalla.
    let off2: () => void = () => {}
    expect(() => {
      off2 = suscribirProduccion(sb, () => {})
    }).not.toThrow()

    // Cada suscripción usó un canal con nombre propio, ninguno repetido.
    expect(sb._creados.length).toBe(2)
    expect(new Set(sb._creados).size).toBe(2)

    off1()
    off2()
  })
})
