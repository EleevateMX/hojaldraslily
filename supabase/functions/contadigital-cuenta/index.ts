// Edge Function: contadigital-cuenta
//
// El tablero de ContaDigital (Isyconta) para KALALEV HOLDING, de solo lectura.
// Junta en una llamada el estado de la cuenta que la API deja ver con los
// secretos que ya viven en el proyecto —nunca en el navegador—:
//
//   * emisor + TIMBRES disponibles (Creditos)    -> conectar.json
//   * serie activa y catálogos                    -> cfdi/utiles.json/{empresa}
//   * producto genérico de pan y su trato fiscal  -> productos.json/{empresa}
//   * clientes dados de alta                      -> clientes.json/{empresa}
//
// Dos acciones:
//   * 'resumen' (default) — todo lo de arriba, de endpoints ya probados.
//   * 'cfdis'            — SONDA: intenta listar los CFDI ya emitidos. El manual
//                          no documenta ese endpoint, así que se prueban varias
//                          rutas y se devuelve la primera que conteste una lista
//                          (o `disponible:false` si ninguna).
//
// AUTOCONTENIDA (sin `_shared`) a propósito, igual que `contadigital-clientes`:
// así se despliega de un archivo. Seguridad: JWT del usuario y
// `fn_puede_facturar()` (gerencia o contabilidad). La API Key vive en los secrets.

import { createClient } from 'jsr:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const BASES: Record<string, string> = {
  pro: 'https://app.contadigital.mx/dev/pro/api',
  pruebas: 'https://app.contadigital.mx/dev/pruebas/api',
}
const CLAVE_SAT_PAN = '50181900'

const json = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } })
const falla = (status: number, codigo: string, mensaje: string, extra: Record<string, unknown> = {}) =>
  json(status, { ok: false, error: { codigo, mensaje }, ...extra })

function desenvolver(c: any): any {
  if (c && typeof c === 'object' && 'Codigo' in c) {
    if (c.Codigo !== 0) throw new Error(`ContaDigital ${c.Codigo}: ${c.Mensaje ?? ''}`)
    return c.Resultado
  }
  return c
}
async function cd(base: string, ruta: string, init: RequestInit): Promise<any> {
  const r = await fetch(base + ruta, init)
  const t = await r.text()
  let b: any
  try { b = t ? JSON.parse(t) : null } catch { b = t }
  if (!r.ok) throw new Error(`HTTP ${r.status} en ${ruta}: ${String(t).slice(0, 200)}`)
  return b
}

/** Las claves del producto que hablan de impuesto, sin el resto del ruido. */
function soloFiscal(prod: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(prod)) {
    const nk = k.toLowerCase()
    if (/exento|tasacero|objeto.*imp|objetoimp|objimp|iva|clavesat|claveprodserv|clave_sat|unidad/.test(nk)) {
      out[k] = prod[k]
    }
  }
  return out
}
/** ¿El producto está a tasa 0% (no exento)? Best-effort sobre el esquema real. */
function esTasaCero(fiscal: Record<string, unknown>): boolean {
  let exento = false, tasaCero = false, ivaCero = false
  for (const [k, v] of Object.entries(fiscal)) {
    const nk = k.toLowerCase()
    if (/exento/.test(nk) && v === true) exento = true
    if (/tasacero|tasa0|tasa_cero/.test(nk) && v === true) tasaCero = true
    if ((/porcentajeiva|tasaiva|tasa_iva/.test(nk) || nk === 'iva' || nk === 'tasa') && Number(v) === 0) ivaCero = true
  }
  return !exento && (tasaCero || ivaCero)
}
/** Cuenta cuántos renglones tiene cada catálogo que sea un arreglo. */
function conteosCatalogo(u: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(u ?? {})) if (Array.isArray(v)) out[k] = v.length
  return out
}

/** Sonda: intenta listar los CFDI emitidos probando rutas plausibles. */
async function sondearCfdis(base: string, token: string, idEmpresa: number) {
  const rutas = [
    `/cfdi.json/${idEmpresa}`,
    `/cfdis.json/${idEmpresa}`,
    `/cfdi/listar.json/${idEmpresa}`,
    `/cfdi/consultar.json/${idEmpresa}`,
    `/comprobantes.json/${idEmpresa}`,
  ]
  const intentos: { ruta: string; resultado: string }[] = []
  for (const ruta of rutas) {
    try {
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), 8000)
      let cuerpo: any = null
      try {
        const r = await fetch(`${base}${ruta}`, { headers: { authorization: `Bearer ${token}` }, signal: ctrl.signal })
        const texto = await r.text()
        try { cuerpo = texto ? JSON.parse(texto) : null } catch { cuerpo = texto }
        if (!r.ok) { intentos.push({ ruta, resultado: `HTTP ${r.status}` }); continue }
      } finally { clearTimeout(t) }
      let dato: any = cuerpo
      if (cuerpo && typeof cuerpo === 'object' && 'Codigo' in cuerpo) {
        if (cuerpo.Codigo !== 0) { intentos.push({ ruta, resultado: `Codigo ${cuerpo.Codigo}: ${cuerpo.Mensaje ?? ''}`.slice(0, 80) }); continue }
        dato = cuerpo.Resultado
      }
      if (Array.isArray(dato)) {
        intentos.push({ ruta, resultado: `OK · ${dato.length} filas` })
        return { disponible: true, ruta, total: dato.length, muestra: dato.slice(0, 50), intentos }
      }
      intentos.push({ ruta, resultado: 'respondió, pero no es una lista' })
    } catch (e) {
      intentos.push({ ruta, resultado: e instanceof Error ? e.message.slice(0, 80) : 'error' })
    }
  }
  return { disponible: false, ruta: null, total: 0, muestra: [], intentos }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const auth = req.headers.get('Authorization') ?? ''
  const sbUsuario = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  })
  const { data: puede } = await sbUsuario.rpc('fn_puede_facturar')
  if (!puede) return falla(403, 'sin_permiso', 'Solo gerencia o contabilidad pueden ver la cuenta de ContaDigital')

  let body: { accion?: 'resumen' | 'cfdis' }
  try { body = await req.json() } catch { body = {} }
  const accion = body.accion ?? 'resumen'

  const apiKey = Deno.env.get('CONTADIGITAL_API_KEY')?.trim()
  const rfc = (Deno.env.get('CONTADIGITAL_RFC') ?? '').trim().toUpperCase()
  const ambiente = (Deno.env.get('CONTADIGITAL_AMBIENTE') ?? 'pro').toLowerCase()
  const base = BASES[ambiente] ?? BASES.pro
  const idProducto = Number(Deno.env.get('CONTADIGITAL_ID_PRODUCTO') ?? '') || null
  const serieSecreto = Deno.env.get('CONTADIGITAL_SERIE')?.trim() || null
  if (!apiKey) return falla(503, 'not_configured', 'Falta CONTADIGITAL_API_KEY', { faltan: ['CONTADIGITAL_API_KEY'] })
  if (!rfc) return falla(503, 'not_configured', 'Falta CONTADIGITAL_RFC', { faltan: ['CONTADIGITAL_RFC'] })

  try {
    const r = desenvolver(await cd(base, '/conectar.json', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ APIKEY: apiKey }),
    }))
    const token = r.Token
    const emp = (r.Empresas ?? []).find((e: any) => (e.RFC ?? '').replace(/\s+/g, '').toUpperCase() === rfc)
    if (!emp) {
      return falla(409, 'empresa_no_alta', `El RFC ${rfc} no está dado de alta en ContaDigital.`, {
        empresasDisponibles: (r.Empresas ?? []).map((e: any) => ({ id: e.Id, rfc: e.RFC, nombre: e.Nombre })),
      })
    }

    if (accion === 'cfdis') {
      const sonda = await sondearCfdis(base, token, emp.Id)
      return json(200, { ok: true, accion, ...sonda })
    }

    const bearer = { authorization: `Bearer ${token}` }
    const [u, productos, clientesCrudo] = await Promise.all([
      cd(base, `/cfdi/utiles.json/${emp.Id}`, { headers: bearer }).then(desenvolver).catch(() => null),
      cd(base, `/productos.json/${emp.Id}`, { headers: bearer }).then(desenvolver).then((x: any) => Array.isArray(x) ? x : (x ? [x] : [])).catch(() => [] as any[]),
      cd(base, `/clientes.json/${emp.Id}`, { headers: bearer }).then(desenvolver).then((x: any) => x ?? []).catch(() => [] as any[]),
    ])

    const series = ((u?.Series ?? []) as any[]).map((s) => ({ id: s.Id ?? null, descripcion: s.Descripcion ?? '' }))
    const prod =
      productos.find((p: any) => Number(p.Id ?? p.IdProducto) === Number(idProducto)) ??
      productos.find((p: any) => String(p.ClaveSat ?? p.ClaveProdServ ?? '') === CLAVE_SAT_PAN) ?? null
    const fiscal = prod ? soloFiscal(prod) : {}
    const clientes = (clientesCrudo as any[]).map((c) => ({
      id: c.Id, rfc: c.RFC, razonSocial: c.RazonSocial,
      regimenFiscal: c.RegimenFiscal ?? null, usoCFDI: c.UsoCFDIDefault ?? null, cp: c.CP ?? null,
    }))

    return json(200, {
      ok: true,
      accion,
      ambiente: ambiente in BASES ? ambiente : 'pro',
      emisor: { id: emp.Id, rfc: emp.RFC, nombre: emp.Nombre, cp: emp.CP ?? null, creditos: emp.Creditos ?? null },
      series,
      serie: series[0]?.descripcion ?? serieSecreto ?? null,
      catalogos: u ? conteosCatalogo(u) : {},
      producto: prod
        ? {
            id: prod.Id ?? prod.IdProducto ?? null,
            claveSat: prod.ClaveSat ?? prod.ClaveProdServ ?? null,
            descripcion: prod.Descripcion ?? prod.Nombre ?? null,
            fiscal,
            tasaCero: esTasaCero(fiscal),
          }
        : null,
      clientes,
    })
  } catch (e) {
    return falla(502, 'contadigital', e instanceof Error ? e.message : String(e))
  }
})
