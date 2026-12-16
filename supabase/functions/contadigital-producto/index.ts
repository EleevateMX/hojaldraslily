// Edge Function: contadigital-producto
//
// Deja el PRODUCTO GENÉRICO DE PAN (CONTADIGITAL_ID_PRODUCTO, el 45977) en IVA
// **Tasa 0%**, no «Exento». La casa pidió que la factura salga a tasa 0; el
// renglón ya manda `TasaCero:true`, pero ContaDigital decide tasa-vs-exento por
// cómo está dado de alta ESE producto en su catálogo. Aquí se corrige por API,
// con los secretos del lado del servidor (nunca en el navegador).
//
// Dos acciones:
//   * 'leer'      — diagnóstico: trae el producto tal cual está hoy. No cambia
//                   nada. Deja copia en `contadigital_diagnostico` para revisar.
//   * 'tasa_cero' — lo corrige: pone a 0%/no-exento las claves fiscales que el
//                   producto traiga (se adapta al esquema real de ContaDigital,
//                   no lo inventa) y lo vuelve a guardar. Deja antes/después en
//                   `contadigital_diagnostico`.
//
// Solo gerencia o contabilidad (`fn_puede_facturar`). El Id del producto sale
// del secreto CONTADIGITAL_ID_PRODUCTO; si ContaDigital respondiera con un Id
// distinto al guardar, la respuesta lo dice (habría creado otro, no actualizado).

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import {
  ContaDigitalError,
  ContaDigitalSinCredenciales,
  conectar,
  configContaDigital,
  empresaPorRfc,
  guardarProducto,
  listarProductos,
} from '../_shared/contadigital.ts'

const json = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } })

const falla = (status: number, codigo: string, mensaje: string, extra: Record<string, unknown> = {}) =>
  json(status, { ok: false, error: { codigo, mensaje }, ...extra })

const CLAVE_SAT_PAN = '50181900'

/**
 * Pone un producto en TASA 0% (no exento), tocando SOLO las claves fiscales que
 * el objeto ya trae (así se adapta al esquema real de ContaDigital en vez de
 * inventar nombres). Devuelve la copia modificada y el «antes» de lo que cambió.
 */
function aTasaCero(prod: Record<string, unknown>): { copia: Record<string, unknown>; antes: Record<string, unknown> } {
  const copia = { ...prod }
  const antes: Record<string, unknown> = {}
  for (const k of Object.keys(copia)) {
    const nk = k.toLowerCase()
    let nuevo: unknown
    if (/exento/.test(nk)) nuevo = false
    else if (/tasacero|tasa0|tasa_cero/.test(nk)) nuevo = true
    else if (/objeto.*imp|objetoimp|objimp/.test(nk)) nuevo = '02'
    else if (/porcentajeiva|tasaiva|tasa_iva/.test(nk)) nuevo = 0
    else if (nk === 'iva') nuevo = 0
    else continue
    if (copia[k] !== nuevo) { antes[k] = copia[k]; copia[k] = nuevo }
  }
  // Red de seguridad: claves canónicas aunque el producto no las trajera.
  copia.TasaCero = true
  copia.PorcentajeIVA = 0
  copia.IVA = 0
  return { copia, antes }
}

/** Resume solo las claves que hablan de impuesto, para enseñarlas sin ruido. */
function soloFiscal(prod: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(prod)) {
    const nk = k.toLowerCase()
    if (/exento|tasacero|objeto.*imp|objetoimp|objimp|iva|clavesat|claveprodserv|clave_sat/.test(nk)) {
      out[k] = prod[k]
    }
  }
  return out
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return falla(405, 'metodo', 'Usa POST')

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const auth = req.headers.get('Authorization') ?? ''

  const sbUsuario = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  })
  const { data: puede } = await sbUsuario.rpc('fn_puede_facturar')
  if (!puede) return falla(403, 'sin_permiso', 'Solo gerencia o contabilidad pueden tocar el producto fiscal')

  let body: { accion?: 'leer' | 'tasa_cero' }
  try { body = await req.json() } catch { body = {} }
  const accion = body.accion ?? 'leer'

  let cfg
  try { cfg = configContaDigital() } catch (e) {
    if (e instanceof ContaDigitalSinCredenciales) return falla(503, 'not_configured', e.message, { faltan: e.faltan })
    throw e
  }
  if (!cfg.rfc) return falla(503, 'not_configured', 'Falta CONTADIGITAL_RFC (RFC del emisor)', { faltan: ['CONTADIGITAL_RFC'] })
  if (!cfg.idProducto) return falla(503, 'not_configured', 'Falta CONTADIGITAL_ID_PRODUCTO', { faltan: ['CONTADIGITAL_ID_PRODUCTO'] })

  const sb = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const anota = async (acc: string, datos: Record<string, unknown>) => {
    try { await sb.from('contadigital_diagnostico').insert({ accion: acc, datos }) } catch { /* no bloquea */ }
  }

  try {
    const { token, empresas } = await conectar(cfg)
    const empresa = empresaPorRfc(empresas, cfg.rfc)
    if (!empresa) return falla(409, 'empresa_no_alta', `El RFC ${cfg.rfc} no está dado de alta en ContaDigital.`)

    const productos = await listarProductos(cfg, token, empresa.Id)
    const prod =
      productos.find((p: Record<string, unknown>) => Number(p.Id ?? p.IdProducto) === Number(cfg.idProducto)) ??
      productos.find((p: Record<string, unknown>) => String(p.ClaveSat ?? p.ClaveProdServ ?? '') === CLAVE_SAT_PAN)
    if (!prod) {
      return falla(404, 'sin_producto',
        `No encontré el producto ${cfg.idProducto} (ClaveSat ${CLAVE_SAT_PAN}) entre los ${productos.length} de ContaDigital.`)
    }

    if (accion === 'leer') {
      await anota('leer', { producto: prod })
      return json(200, { ok: true, accion, id: prod.Id ?? prod.IdProducto, fiscal: soloFiscal(prod), producto: prod })
    }

    if (accion === 'tasa_cero') {
      const { copia, antes } = aTasaCero(prod)
      const guardado = await guardarProducto(cfg, token, copia)
      const idGuardado = guardado?.Id ?? guardado?.IdProducto ?? null
      const mismoId = Number(idGuardado) === Number(cfg.idProducto)
      await anota('tasa_cero', { antes, enviado: copia, guardado, mismoId })
      return json(200, {
        ok: true,
        accion,
        mismoId,
        id: idGuardado,
        antes,
        fiscal: soloFiscal((guardado && typeof guardado === 'object') ? guardado : copia),
        aviso: mismoId
          ? 'Producto actualizado a Tasa 0%. La próxima factura sale a tasa 0% (las ya timbradas no cambian).'
          : `OJO: ContaDigital devolvió el Id ${idGuardado}, distinto al ${cfg.idProducto}. Puede haber creado otro producto; revísalo antes de facturar.`,
      })
    }

    return falla(400, 'accion', 'Acción no reconocida (leer | tasa_cero)')
  } catch (e) {
    if (e instanceof ContaDigitalError) return falla(502, 'contadigital', e.message, { codigo: e.codigo, detalle: e.crudo })
    return falla(500, 'interno', e instanceof Error ? e.message : 'Error inesperado')
  }
})
