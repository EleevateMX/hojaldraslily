// Edge Function: contadigital-cancelar
//
// Cancela una factura global EN CONTADIGITAL (ante el SAT) y, SOLO si ContaDigital
// lo confirma, libera sus folios en el sistema para rehacer la global. El orden
// importa: primero el CFDI se cancela de verdad, después se sueltan las notas.
// Si ContaDigital falla, NO se toca nada local —no se liberan folios con el CFDI
// todavía vivo— y se devuelve el error con la respuesta cruda para verlo.
//
// El contador elige el MOTIVO del SAT desde el módulo:
//   01 — comprobante con errores CON relación (exige el UUID que lo sustituye)
//   02 — comprobante con errores SIN relación
//   03 — no se llevó a cabo la operación
//   04 — operación nominativa relacionada en una factura global
//
// Casos sin timbrar (prefactura / error) o `solo_liberar` (ya se canceló en el
// portal): no hay nada que cancelar en el SAT, solo se liberan los folios.
//
// Solo gerencia o contabilidad (`fn_puede_facturar`). Deja rastro de la
// cancelación en `contadigital_diagnostico`.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import {
  ContaDigitalError,
  ContaDigitalSinCredenciales,
  cancelarCfdi,
  conectar,
  configContaDigital,
  empresaPorRfc,
} from '../_shared/contadigital.ts'

const json = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } })

const falla = (status: number, codigo: string, mensaje: string, extra: Record<string, unknown> = {}) =>
  json(status, { ok: false, error: { codigo, mensaje }, ...extra })

const MOTIVOS = ['01', '02', '03', '04']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return falla(405, 'metodo', 'Usa POST')

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const auth = req.headers.get('Authorization') ?? ''

  const sbUsuario = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  })
  const { data: puede } = await sbUsuario.rpc('fn_puede_facturar')
  if (!puede) return falla(403, 'sin_permiso', 'Solo gerencia o contabilidad pueden cancelar facturas')

  let body: { factura_id?: string; motivo?: string; folio_sustitucion?: string; solo_liberar?: boolean }
  try { body = await req.json() } catch { return falla(400, 'cuerpo', 'JSON inválido') }
  if (!body.factura_id) return falla(400, 'falta_id', 'Falta el id de la factura')

  const sb = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const anota = async (datos: Record<string, unknown>) => {
    try { await sb.from('contadigital_diagnostico').insert({ accion: 'cancelar', datos }) } catch { /* no bloquea */ }
  }
  const liberar = async () => {
    const { data } = await sb.rpc('fn_cancelar_factura_global', { p_id: body.factura_id })
    const n = Array.isArray(data) ? (data[0]?.folios_liberados ?? 0) : (data?.folios_liberados ?? 0)
    return n as number
  }

  // --- La factura que se va a cancelar ---------------------------------------
  const { data: factura } = await sb.from('facturas_globales').select('*').eq('id', body.factura_id).maybeSingle()
  if (!factura) return falla(404, 'no_existe', 'Esa factura ya no existe')
  if (factura.estatus === 'cancelada') {
    const n = await liberar()
    return json(200, { ok: true, yaCancelada: true, folios_liberados: n })
  }

  const uuid = (factura.uuid ?? '').trim()
  const esTimbrada = factura.estatus === 'timbrada' && !!uuid

  // --- Sin timbrar, o «ya la cancelé en el portal»: solo liberar --------------
  if (body.solo_liberar || !esTimbrada) {
    const n = await liberar()
    return json(200, { ok: true, soloLocal: true, folios_liberados: n })
  }

  // --- Cancelar el CFDI en ContaDigital --------------------------------------
  const motivo = (body.motivo ?? '').trim()
  if (!MOTIVOS.includes(motivo)) {
    return falla(400, 'motivo', 'Elige un motivo del SAT (01, 02, 03 o 04)')
  }
  const folioSustitucion = (body.folio_sustitucion ?? '').trim()
  if (motivo === '01' && !folioSustitucion) {
    return falla(400, 'falta_sustituto', 'El motivo 01 exige el UUID de la factura que la sustituye')
  }

  let cfg
  try { cfg = configContaDigital() } catch (e) {
    if (e instanceof ContaDigitalSinCredenciales) return falla(503, 'not_configured', e.message, { faltan: e.faltan })
    throw e
  }
  if (!cfg.rfc) return falla(503, 'not_configured', 'Falta CONTADIGITAL_RFC (RFC del emisor)', { faltan: ['CONTADIGITAL_RFC'] })

  try {
    const { token, empresas } = await conectar(cfg)
    const empresa = empresaPorRfc(empresas, cfg.rfc)
    if (!empresa) return falla(409, 'empresa_no_alta', `El RFC ${cfg.rfc} no está dado de alta en ContaDigital.`)

    const idCd = (factura.respuesta as { Resultado?: { Id?: number } } | null)?.Resultado?.Id
    const res = await cancelarCfdi(cfg, token, {
      id: idCd ?? undefined,
      uuid,
      idEmpresa: Number(factura.id_empresa ?? empresa.Id),
      motivo,
      folioSustitucion,
    })

    // Éxito = el sobre de ContaDigital con Codigo 0. Si su respuesta usara otro
    // indicador, queda en el diagnóstico y se afina; MIENTRAS no haya éxito claro
    // NO se liberan folios (el CFDI podría seguir vivo).
    const okCd = !!res && typeof res === 'object' && res.Codigo === 0
    await anota({ factura_id: body.factura_id, uuid, motivo, folioSustitucion, idCd, respuesta: res, okCd })

    if (!okCd) {
      return falla(502, 'no_cancelada',
        (res && typeof res === 'object' && res.Mensaje) || 'ContaDigital no confirmó la cancelación. No se liberaron folios.',
        { cancelacion: res })
    }

    const n = await liberar()
    return json(200, { ok: true, folios_liberados: n, cancelacion: res })
  } catch (e) {
    if (e instanceof ContaDigitalError) {
      await anota({ factura_id: body.factura_id, uuid, motivo, error: e.message, codigo: e.codigo, detalle: e.crudo })
      return falla(502, 'contadigital', e.message, { codigo: e.codigo, detalle: e.crudo })
    }
    return falla(500, 'interno', e instanceof Error ? e.message : 'Error inesperado')
  }
})
