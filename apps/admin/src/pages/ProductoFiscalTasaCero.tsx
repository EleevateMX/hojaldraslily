import { useState } from 'react'
import { sb } from '../lib/sb'
import { revisarProductoFiscal, ponerProductoTasaCero, type ProductoFiscal } from '@lily/supabase'
import { mensajeDeError } from '@lily/utils'
import { ErrorMsg, OkMsg, cx } from '../ui'

/**
 * Admin → Facturación: dejar el PRODUCTO GENÉRICO DE PAN en IVA **Tasa 0%**, no
 * «Exento», en ContaDigital. La casa pidió que la factura salga a tasa 0.
 *
 * El renglón del CFDI ya manda `TasaCero:true`; quien decide tasa-vs-exento es
 * ContaDigital, por cómo está dado de alta ese producto en su catálogo. Este
 * panel lo corrige por API (con la sesión de gerencia/contabilidad), sin entrar
 * al portal. Primero **Revisar** (ver cómo está hoy), luego **Poner en Tasa 0%**.
 *
 * `fuente*` están para el arnés de `mirar/producto-fiscal.html`.
 */

/** Pinta un objeto de claves fiscales (objeto de impuesto, exento, IVA…). */
function Claves({ datos }: { datos: Record<string, unknown> }) {
  const filas = Object.entries(datos ?? {})
  if (filas.length === 0) return <p className={`text-sm ${cx.muted}`}>—</p>
  return (
    <div className={cx.tableWrap}>
      <table className={cx.table}>
        <tbody className={cx.tbody}>
          {filas.map(([k, v]) => (
            <tr key={k} className={cx.tr}>
              <td className={`${cx.td} font-mono text-xs`}>{k}</td>
              <td className={`${cx.td} font-mono text-xs`}>{String(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function ProductoFiscalTasaCero({
  alRevisar = () => revisarProductoFiscal(sb),
  alPoner = () => ponerProductoTasaCero(sb),
}: {
  alRevisar?: () => Promise<ProductoFiscal>
  alPoner?: () => Promise<ProductoFiscal>
} = {}) {
  const [abierto, setAbierto] = useState(false)
  const [cargando, setCargando] = useState(false)
  const [res, setRes] = useState<ProductoFiscal | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState(false)

  async function correr(accion: 'leer' | 'tasa_cero') {
    setCargando(true); setError(null); setOk(null)
    try {
      const r = accion === 'leer' ? await alRevisar() : await alPoner()
      setRes(r)
      if (!r.ok) {
        setError(r.error?.mensaje ?? 'ContaDigital no respondió bien.')
      } else if (accion === 'tasa_cero') {
        setOk(r.aviso ?? 'Producto actualizado.')
        setConfirmar(false)
      }
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setCargando(false)
    }
  }

  return (
    <div className="rounded-sa-lg border border-sa-green-ink/15 bg-white p-4 md:p-5">
      <button
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div>
          <p className="font-display text-base text-sa-green-ink">Producto fiscal — Tasa 0%</p>
          <p className={`text-xs ${cx.muted}`}>
            Que la factura salga a <b>IVA Tasa 0%</b> y no «Exento». Corrige el producto de pan en ContaDigital.
          </p>
        </div>
        <span className={`text-sm ${cx.muted}`}>{abierto ? 'Ocultar' : 'Abrir'}</span>
      </button>

      {abierto && (
        <div className="mt-4 space-y-4">
          <p className="text-xs text-sa-green-ink/70">
            El renglón del CFDI ya manda tasa 0; quien decide «Tasa 0%» vs «Exento» es ContaDigital, por cómo está
            dado de alta el producto de pan. <b>Revisa</b> cómo está hoy y, si dice exento, <b>ponlo en Tasa 0%</b>.
            Las facturas <b>ya timbradas</b> no cambian (ésas se rehacen con Cancelar).
          </p>

          <div className="flex flex-wrap gap-2">
            <button className={cx.btnSec} disabled={cargando} onClick={() => void correr('leer')}>
              {cargando ? 'Consultando…' : 'Revisar producto'}
            </button>
            {!confirmar ? (
              <button className={cx.btnPrimary} disabled={cargando} onClick={() => { setConfirmar(true); setOk(null) }}>
                Poner en Tasa 0%
              </button>
            ) : (
              <>
                <button className={cx.btnPrimary} disabled={cargando} onClick={() => void correr('tasa_cero')}>
                  {cargando ? 'Aplicando…' : 'Sí, aplicar Tasa 0%'}
                </button>
                <button className={cx.btnSec} disabled={cargando} onClick={() => setConfirmar(false)}>
                  Cancelar
                </button>
              </>
            )}
          </div>

          {error && <ErrorMsg>{error}</ErrorMsg>}
          {ok && <OkMsg>{ok}</OkMsg>}

          {res?.ok && (
            <div className="space-y-3">
              <p className={cx.label}>
                Producto en ContaDigital {res.id != null && <span className="font-mono">· Id {String(res.id)}</span>}
                {res.mismoId === false && <span className="text-sa-green-deep"> · ¡Id distinto! revísalo</span>}
              </p>
              {res.antes && Object.keys(res.antes).length > 0 && (
                <div>
                  <p className={`${cx.label} mb-1`}>Antes (lo que cambió)</p>
                  <Claves datos={res.antes} />
                </div>
              )}
              <div>
                <p className={`${cx.label} mb-1`}>{res.accion === 'tasa_cero' ? 'Ahora (fiscal)' : 'Así está hoy (fiscal)'}</p>
                <Claves datos={res.fiscal ?? {}} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
