// Edge Function: contadigital-facturar
//
// Timbra la FACTURA GLOBAL con ContaDigital (Isyconta): una factura a público
// en general. El pan va a TASA 0% de IVA, así que subtotal = total. Tres modos
// (por `modo` en el body):
//   * 'dia'     (default) — un día: un renglón por folio real de ese día.
//   * 'periodo' — un rango de fechas: un renglón por folio real del rango.
//   * 'manual'  — un IMPORTE que teclea la contadora para un periodo, de un
//                 solo renglón. Es el puente de la transición mientras el POS
//                 no captura todas las ventas; va marcado (`tipo='manual'`) y
//                 es el ÚNICO camino donde el total no lo pone el servidor.
//
// Lo que NO se negocia:
//   * **En 'dia' y 'periodo' el total lo decide el servidor.** Los folios y sus
//     totales salen de `fn_facturacion_dia` / `fn_facturacion_periodo` (ordenes
//     pagadas, no canceladas, en Mérida), nunca de la pantalla. En 'manual' el
//     importe sí viene de la pantalla —es su razón de ser— y por eso va aparte.
//   * **Solo gerencia o contabilidad.** Exige el JWT del usuario y pregunta
//     `fn_puede_facturar()` (gerencia + el rol 'contabilidad').
//   * **Un periodo no se timbra dos veces.** El FolioOriginal identifica al
//     día/rango; si ya hay una timbrada para ese mismo se devuelve esa. Y un
//     folio amparado por una global queda registrado en
//     `facturas_globales_folios`, así que no entra en otra (anti doble).
//   * **La API Key vive en los secrets**, nunca en el repo ni en el navegador.
//   * **Sin emisor no se finge nada.** Si el RFC no está dado de alta en
//     ContaDigital, se detiene con un mensaje claro; no inventa una factura.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import {
  ContaDigitalError,
  ContaDigitalSinCredenciales,
  clientePorRfc,
  conectar,
  configContaDigital,
  empresaPorRfc,
  fechaContaDigital,
  porClave,
  porDescripcion,
  timbrar,
  utiles,
} from '../_shared/contadigital.ts'

const RFC_PUBLICO = 'XAXX010101000'

// La leyenda por omisión del CFDI: lo que vende una panadería (clave SAT
// 50181900, «Pan, galletas y pastelitos dulces»). Se usa cuando la contadora no
// teclea una descripción propia, para que el concepto describa el producto y no
// solo un «Folio N» pelón.
const LEYENDA_PANADERIA = 'Venta de pan y productos de panadería'

const json = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } })

const falla = (status: number, codigo: string, mensaje: string, extra: Record<string, unknown> = {}) =>
  json(status, { ok: false, error: { codigo, mensaje }, ...extra })

const redondea = (n: number) => Math.round(Number(n) * 100) / 100

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return falla(405, 'metodo', 'Usa POST')

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const auth = req.headers.get('Authorization') ?? ''

  // --- Solo gerencia o contabilidad ------------------------------------------
  const sbUsuario = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  })
  const { data: puedeFacturar } = await sbUsuario.rpc('fn_puede_facturar')
  if (!puedeFacturar) return falla(403, 'sin_permiso', 'Solo gerencia o contabilidad pueden facturar')
  const { data: { user } } = await sbUsuario.auth.getUser()

  let body: {
    modo?: 'dia' | 'periodo' | 'manual'
    fecha?: string; desde?: string; hasta?: string
    total?: number; periodicidad?: string
    ambiente?: string; solo_guardar?: boolean; comentario?: string
    prefactura_id?: string; renglon_unico?: boolean
    // Qué banco se timbra (solo en 'periodo'): 'tarjeta' (Banorte) | 'inbursa'
    // (Terminal 2) | 'transferencia' | 'efectivo'. Vacío = global combinada.
    banco?: string
    // Forma de pago del SAT, opcional: si viene, manda sobre la del banco.
    // Ej. '28' (tarjeta de débito), '03' (transferencia), '01' (efectivo).
    forma_pago?: string
  }
  try { body = await req.json() } catch { return falla(400, 'cuerpo', 'JSON inválido') }

  const sb = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  // Timbrar una PREFACTURA ya guardada: se reconstruye desde su fila (mismo
  // periodo, total, periodicidad y descripción) y se timbra EN SU LUGAR, para
  // que no quede una prefactura 'pendiente' y una timbrada aparte.
  let reTimbrarId: string | null = null
  if (body.prefactura_id) {
    const { data: pf } = await sb.from('facturas_globales').select('*').eq('id', body.prefactura_id).maybeSingle()
    if (!pf) return falla(404, 'no_existe', 'Esa prefactura ya no existe')
    if (pf.estatus !== 'pendiente') return falla(409, 'no_pendiente', `Esa factura ya está ${pf.estatus}; solo se timbran las prefacturas pendientes`)
    reTimbrarId = pf.id as string
    body.modo = (pf.tipo === 'diaria' ? 'dia' : pf.tipo) as 'dia' | 'periodo' | 'manual'
    body.fecha = pf.periodo_desde
    body.desde = pf.periodo_desde
    body.hasta = pf.periodo_hasta
    body.total = Number(pf.total)
    body.periodicidad = pf.periodicidad
    body.comentario = pf.comentario ?? undefined
    body.renglon_unico = pf.renglon_unico
    body.banco = pf.banco ?? undefined
    body.solo_guardar = false
  }

  const modo = body.modo ?? 'dia'
  // Un solo renglón con el total (lo común/limpio) o un renglón por folio.
  const renglonUnico = body.renglon_unico === true
  // Descripción opcional que la contadora puede mover. Vacía = leyenda de
  // panadería por omisión. Con texto, se antepone al folio en el CFDI.
  const comentario = (body.comentario ?? '').trim().slice(0, 900)
  const esFecha = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)
  const soloDigitos = (s: string) => s.replaceAll('-', '')

  // Qué se factura, según el modo. `lineas` son los folios reales (vacío en
  // 'manual'); el mes/año del complemento global salen de `periodoDesde`.
  let lineas: { folio: number; total: number }[] = []
  let total = 0
  let folioOriginal = ''
  let tipo: 'diaria' | 'periodo' | 'manual' = 'diaria'
  let periodoDesde = ''
  let periodoHasta = ''
  let fechaFila = ''
  let periodicidadGlobal = '01'
  let comentarioManual = ''

  // '01' diario, '02' semanal, '03' quincenal, '04' mensual.
  const periodicidadPedida = ['02', '03', '04'].includes(body.periodicidad ?? '') ? body.periodicidad! : '04'

  if (modo === 'dia') {
    const fecha = (body.fecha ?? '').trim()
    if (!esFecha(fecha)) return falla(400, 'fecha', 'Falta la fecha (YYYY-MM-DD)')
    const { data: ventas, error: eVentas } = await sb.rpc('fn_facturacion_dia', { p_fecha: fecha })
    if (eVentas) return falla(500, 'ventas', `No se pudo leer el día: ${eVentas.message}`)
    if (!ventas || ventas.length === 0) return falla(400, 'sin_ventas', `No hay ventas por facturar el ${fecha}`)
    lineas = (ventas as { folio: number; total: number }[]).map((v) => ({ folio: v.folio, total: redondea(v.total) }))
    total = redondea(lineas.reduce((s, l) => s + l.total, 0))
    folioOriginal = `GLOBAL-${soloDigitos(fecha)}`
    tipo = 'diaria'; periodoDesde = fecha; periodoHasta = fecha; fechaFila = fecha; periodicidadGlobal = '01'
  } else if (modo === 'periodo') {
    const desde = (body.desde ?? '').trim(), hasta = (body.hasta ?? '').trim()
    if (!esFecha(desde) || !esFecha(hasta)) return falla(400, 'periodo', 'Falta el rango (desde/hasta, YYYY-MM-DD)')
    if (hasta < desde) return falla(400, 'periodo', 'El fin del periodo es antes del inicio')
    // Por banco (Banorte/Inbursa/Transferencia) o combinada. Cada banco es su
    // propia global, con su propio FolioOriginal, para timbrar una por banco.
    const banco = (body.banco ?? '').trim()
    if (banco && !['tarjeta', 'inbursa', 'transferencia', 'efectivo'].includes(banco)) {
      return falla(400, 'banco', 'Banco no reconocido (tarjeta | inbursa | transferencia | efectivo)')
    }
    const { data: ventas, error: eVentas } = banco
      ? await sb.rpc('fn_facturacion_periodo_banco', { p_desde: desde, p_hasta: hasta, p_banco: banco })
      : await sb.rpc('fn_facturacion_periodo', { p_desde: desde, p_hasta: hasta })
    if (eVentas) return falla(500, 'ventas', `No se pudo leer el periodo: ${eVentas.message}`)
    if (!ventas || ventas.length === 0) return falla(400, 'sin_ventas', `No hay ventas por facturar entre el ${desde} y el ${hasta}${banco ? ` por ${banco}` : ''}`)
    lineas = (ventas as { folio: number; total: number }[]).map((v) => ({ folio: v.folio, total: redondea(v.total) }))
    total = redondea(lineas.reduce((s, l) => s + l.total, 0))
    folioOriginal = `GLOBAL-${soloDigitos(desde)}-${soloDigitos(hasta)}${banco ? `-${banco.toUpperCase()}` : ''}`
    tipo = 'periodo'; periodoDesde = desde; periodoHasta = hasta; fechaFila = hasta; periodicidadGlobal = periodicidadPedida
  } else if (modo === 'manual') {
    const desde = (body.desde ?? '').trim(), hasta = (body.hasta ?? '').trim()
    if (!esFecha(desde) || !esFecha(hasta)) return falla(400, 'periodo', 'Falta el periodo (desde/hasta, YYYY-MM-DD)')
    if (hasta < desde) return falla(400, 'periodo', 'El fin del periodo es antes del inicio')
    total = redondea(Number(body.total))
    if (!(total > 0)) return falla(400, 'total', 'Falta el importe a facturar (mayor que 0)')
    folioOriginal = `GLOBAL-MANUAL-${soloDigitos(desde)}-${soloDigitos(hasta)}`
    tipo = 'manual'; periodoDesde = desde; periodoHasta = hasta; fechaFila = hasta; periodicidadGlobal = periodicidadPedida
    comentarioManual = `${LEYENDA_PANADERIA} al público en general del ${desde} al ${hasta}`
  } else {
    return falla(400, 'modo', 'Modo no reconocido (dia | periodo | manual)')
  }

  const [anioGlobal, mesGlobal] = periodoDesde.split('-')

  // --- Ya timbrada: idempotente ---------------------------------------------
  const { data: yaHay } = await sb
    .from('facturas_globales')
    .select('*')
    .eq('folio_original', folioOriginal)
    .eq('estatus', 'timbrada')
    .maybeSingle()
  if (yaHay) return json(200, { ok: true, yaExistia: true, factura: yaHay })

  // --- FolioOriginal sin choque ---------------------------------------------
  // ContaDigital RESERVA el FolioOriginal en CADA envío: también en SoloGuardar
  // (una prefactura) y en un intento que quedó en 'error'. Re-timbrar con el
  // MISMO folio rebota con "Ya existe otra factura con FolioOriginal ... modifique
  // el dato". Por eso el folio que VE ContaDigital lleva un sufijo de reintento
  // cuando ya hay filas con ese folio base; el folio_original LOCAL (idempotencia
  // y amparo de folios) se queda limpio. No se afloja el anti-doble: esa garantía
  // vive en facturas_globales_folios (un folio de venta no se ampara dos veces) y
  // en el corte de 'ya timbrada' de arriba — no en el texto del FolioOriginal.
  const { count: previos } = await sb
    .from('facturas_globales')
    .select('id', { count: 'exact', head: true })
    .eq('folio_original', folioOriginal)
    .neq('estatus', 'timbrada')
  const folioParaContaDigital = (previos ?? 0) > 0
    ? `${folioOriginal}-R${(previos ?? 0) + 1}`
    : folioOriginal

  // --- Config + conexión -----------------------------------------------------
  let cfg
  try { cfg = configContaDigital() } catch (e) {
    if (e instanceof ContaDigitalSinCredenciales) return falla(503, 'not_configured', e.message, { faltan: e.faltan })
    throw e
  }
  if (body.ambiente === 'pruebas' || body.ambiente === 'pro') {
    cfg = { ...cfg, ambiente: body.ambiente, base: cfg.base.replace(/\/(pro|pruebas)\//, `/${body.ambiente}/`) }
  }
  if (!cfg.rfc) return falla(503, 'not_configured', 'Falta CONTADIGITAL_RFC (RFC del emisor)', { faltan: ['CONTADIGITAL_RFC'] })

  try {
    const { token, empresas } = await conectar(cfg)
    const empresa = empresaPorRfc(empresas, cfg.rfc)
    if (!empresa) {
      return falla(409, 'empresa_no_alta',
        `El RFC ${cfg.rfc} todavía no está dado de alta en ContaDigital. ` +
        `Hay que crear esa empresa (con su CSD) en ContaDigital antes de poder timbrar.`,
        { empresas_disponibles: empresas.map((e) => ({ RFC: e.RFC, Nombre: e.Nombre, Creditos: e.Creditos })) })
    }
    if (empresa.Creditos <= 0) {
      return falla(409, 'sin_timbres', `La empresa ${empresa.Nombre} no tiene timbres disponibles en ContaDigital.`)
    }

    // --- Catálogos del emisor ------------------------------------------------
    const u = await utiles(cfg, token, empresa.Id)
    const idRFC = u.IdRFC
    const idExp = u.IdExpedidoENDefault
    const cp = empresa.CP || ''
    const serie = (cfg.serie ? porDescripcion(u.Series, cfg.serie) : null) ?? porDescripcion(u.Series, 'factura') ?? (u.Series ?? [])[0]
    const moneda = porDescripcion(u.Monedas, 'peso') ?? (u.Monedas ?? [])[0]
    // Forma de pago del SAT según CÓMO se cobró, para que el CFDI no diga
    // siempre «01 Efectivo». La casa la fijó por banco: Terminal 1 (Banorte) y
    // Terminal 2 (Inbursa) = «28 Tarjeta de débito»; Transferencia = «03»;
    // Efectivo = «01». En día/combinada/manual, efectivo por omisión. La
    // contadora puede forzar otra con `forma_pago` (su clave SAT).
    const buscaForma = (needles: string[]) =>
      (u.FormasDePago ?? []).find((f: { Descripcion?: string }) =>
        needles.some((n) => String(f.Descripcion ?? '').toLowerCase().includes(n))) ?? null
    const FORMA_POR_BANCO: Record<string, string[]> = {
      tarjeta: ['débito', 'debito', '28'],
      inbursa: ['débito', 'debito', '28'],
      transferencia: ['transferencia', '03'],
      efectivo: ['efectivo', '01'],
    }
    const bancoForma = (body.banco ?? '').trim()
    const formaForzada = (body.forma_pago ?? '').trim().toLowerCase()
    const forma =
      (formaForzada ? buscaForma([formaForzada]) : null) ??
      (FORMA_POR_BANCO[bancoForma] ? buscaForma(FORMA_POR_BANCO[bancoForma]) : null) ??
      porDescripcion(u.FormasDePago, 'efectivo') ?? (u.FormasDePago ?? [])[0]
    const usoS01 = porClave(u.UsosDeCFDI, 'S01')
    if (!usoS01) return falla(409, 'sin_uso', 'El emisor no tiene el uso de CFDI S01 (Sin efectos fiscales) disponible.')

    if (!serie) return falla(409, 'sin_serie',
      'El emisor no tiene una serie de facturas configurada en ContaDigital. ' +
      'Hay que crear una serie en el portal de ContaDigital (Configuración de la empresa → Series/Folios); ' +
      'la API no crea series.')

    if (!cfg.idProducto || !cfg.idUm) {
      return falla(503, 'not_configured',
        'Falta configurar el producto/unidad genéricos para la factura global ' +
        '(CONTADIGITAL_ID_PRODUCTO y CONTADIGITAL_ID_UM).',
        { faltan: [!cfg.idProducto && 'CONTADIGITAL_ID_PRODUCTO', !cfg.idUm && 'CONTADIGITAL_ID_UM'].filter(Boolean) })
    }

    // --- Receptor: público en general ---------------------------------------
    const cliente = await clientePorRfc(cfg, token, empresa.Id, RFC_PUBLICO)
    // ContaDigital devuelve el cliente con el campo `Id` (no `IdCliente`).
    const idCliente = cliente?.Id ?? cliente?.IdCliente
    if (!cliente || !idCliente) {
      return falla(409, 'sin_cliente_global',
        `Falta dar de alta el cliente "Público en General" (RFC ${RFC_PUBLICO}) en ContaDigital para esta empresa.`)
    }

    // --- Armar la factura global --------------------------------------------
    // 'dia'/'periodo': un renglón por folio real. 'manual': un solo renglón con
    // el importe que tecleó la contadora.
    const renglon = (importe: number, comentario: string) => ({
      IdProducto: cfg.idProducto, IdUM: cfg.idUm,
      Cantidad: 1, Precio: importe, Descuento: 0,
      // TASA 0% (gravado a 0), NO exento. ContaDigital trata `TasaCero: true`
      // como EXENTO en el CFDI (comprobado leyendo el XML: TipoFactor="Exento");
      // con `TasaCero: false` + `PorcentajeIVA: 0` emite el traslado de IVA a
      // Tasa 0.000000 (TipoFactor="Tasa"), que es lo que la casa quiere.
      PorcentajeIVA: 0, IVA: 0, TasaCero: false,
      TasaIEPS: 0, ImporteIEPS: 0,
      BaseRetIVA: 0, TipoRetIVA: 0, RetIVA: 0, TasaISR: 0, RetISR: 0,
      Importe: importe, Total: importe,
      Comentarios: comentario,
      ClaveIdentificacion: '01010101',
    })
    // Cada renglón describe el producto de panadería y referencia su folio:
    // «<descripción> · Folio N». Si la contadora no tecleó descripción propia,
    // va la leyenda de panadería por omisión (no un «Folio N» pelón).
    const productos = tipo === 'manual'
      ? [renglon(total, comentario || comentarioManual)]
      : renglonUnico
        ? [renglon(total, comentario || LEYENDA_PANADERIA)]
        : lineas.map((l) => renglon(l.total, `${comentario || LEYENDA_PANADERIA} · Folio ${l.folio}`))

    const factura: Record<string, unknown> = {
      Id: 0,
      IdEmpresa: empresa.Id,
      IdRFC: idRFC,
      FolioOriginal: folioParaContaDigital,
      Fecha: fechaContaDigital(),
      TipoComprobante: (porClave(u.TiposDeComprobante, 'Factura')?.Clave) ?? 'Factura',
      IdSerie: serie.Id,
      IdSucursal: idExp,
      IdLugarDeExpedicion: idExp,
      LugarDeExpedicion: cp,
      IdCliente: idCliente,
      IdSucursalCliente: cliente.IdSucursalDefault ?? cliente.IdSucursalCliente ?? 0,
      UsoCFDI: usoS01.Clave,
      // '0' = sin relación. ContaDigital rechaza la cadena vacía ("Es necesario
      // que especifique el dato para el campo TipoRelacion"), aun omitiéndola.
      TipoRelacion: '0',
      CFDIRelacionados: '',
      TipoDeCambio: 1,
      IdMoneda: moneda?.Id ?? 0,
      IdBanco: 0,
      MetodoDePago: 'PUE',
      IdFormaDePago: forma?.Id ?? 0,
      FormaDePago: forma?.Descripcion ?? 'Efectivo',
      Descuento: 0,
      PorcentajeIVA: 0, IVA: 0,
      RetencionISR: 0, TipoRetencionIVA: 0, RetencionIVA: 0, IEPS: 0,
      TotalImpuestosLocalesRetenidos: 0, TotalImpuestosLocalesTrasladados: 0,
      Subtotal: total, Total: total,
      Productos: productos,
      // Complemento global: periodicidad del periodo, con el mes y el año de su
      // inicio (en 'dia' el inicio es el propio día).
      PeriodicidadGlobal: periodicidadGlobal,
      MesesGlobal: mesGlobal,
      AnioGlobal: Number(anioGlobal),
      AgregarLeyendasFiscales: false,
      TipoComplementoAddenda: 0,
      SoloGuardar: body.solo_guardar === true,
    }

    const res = await timbrar(cfg, token, factura)
    const esPrefactura = body.solo_guardar === true
    const timbrada = res.Codigo === 0 && !!res.Resultado?.UUID
    // En SoloGuardar, ContaDigital NO timbra ni da UUID: guarda una PREFACTURA y
    // contesta Codigo 2 («Pre-factura guardada correctamente»). Eso es éxito, no
    // error: queda como 'pendiente' (sin UUID) para revisarla/moverla y timbrar
    // después. Un error real da otro código y sí cae a 'error'.
    const preGuardada = esPrefactura && (res.Codigo === 2 || res.Codigo === 0)
    const exito = timbrada || preGuardada
    const fila = {
      fecha: fechaFila, folio_original: folioOriginal, ambiente: cfg.ambiente, id_empresa: empresa.Id,
      tipo, periodo_desde: periodoDesde, periodo_hasta: periodoHasta, periodicidad: periodicidadGlobal,
      uuid: res.Resultado?.UUID ?? null,
      serie: res.Resultado?.Serie ?? serie.Descripcion,
      folio_cfdi: res.Resultado?.Folio ?? null,
      estatus: timbrada ? 'timbrada' : preGuardada ? 'pendiente' : 'error',
      num_folios: lineas.length, subtotal: total, iva: 0, total,
      comentario: comentario || null, renglon_unico: renglonUnico,
      pdf_link: res.PdfLink ?? null, xml_link: res.XmlLink ?? null,
      mensaje: res.Mensaje ?? null, respuesta: res as unknown,
      banco: (body.banco ?? '').trim() || null,
      creado_por: user?.id ?? null, updated_at: new Date().toISOString(),
    }
    // Timbrar una prefactura ACTUALIZA su fila (de 'pendiente' a 'timbrada');
    // una global nueva INSERTA. Si el re-timbrado de una prefactura FALLA, se
    // deja 'pendiente' tal cual para reintentar (no se degrada a 'error').
    let guardada: { id: string } | null = null
    if (reTimbrarId) {
      if (!exito) {
        return falla(502, 'no_timbrada', res.Mensaje || 'ContaDigital no timbró la prefactura')
      }
      const up = await sb.from('facturas_globales').update(fila).eq('id', reTimbrarId).select().single()
      guardada = up.data as { id: string } | null
    } else {
      const ins = await sb.from('facturas_globales').insert(fila).select().single()
      guardada = ins.data as { id: string } | null
      if (!exito) {
        return falla(502, 'no_timbrada', res.Mensaje || 'ContaDigital no timbró la factura', { factura: guardada })
      }
    }

    // Deja registro de qué folios quedaron amparados, para que no entren en otra
    // global. Una PREFACTURA no ampara folios (todavía no es la factura real), y
    // 'manual' tampoco (es un importe, no una lista).
    if (guardada && lineas.length > 0 && !esPrefactura) {
      const bancoAmparo = (body.banco ?? '').trim() || 'todos'
      await sb.from('facturas_globales_folios').insert(
        lineas.map((l) => ({ factura_id: (guardada as { id: string }).id, folio_venta: l.folio, banco: bancoAmparo })),
      )
    }
    return json(200, { ok: true, prefactura: preGuardada, factura: guardada })
  } catch (e) {
    if (e instanceof ContaDigitalError) {
      return falla(502, 'contadigital', e.message, { codigo: e.codigo, detalle: e.crudo })
    }
    return falla(500, 'interno', e instanceof Error ? e.message : 'Error inesperado')
  }
})
