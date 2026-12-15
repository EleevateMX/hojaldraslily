-- Timbrar la factura global SEPARADA POR BANCO.
--
-- La casa (15/12): el global se timbra uno por banco —una factura para Banorte
-- (Terminal 1 · tarjeta), una para Inbursa (Terminal 2) y una para
-- Transferencia—, siempre desglosado. Antes el periodo timbraba UNA sola global
-- con tarjeta+inbursa+transferencia juntas.
--
-- Anti doble factura POR BANCO: un folio mixto (parte tarjeta, parte
-- transferencia) va en la global de Banorte por su parte de tarjeta y en la de
-- Transferencia por su parte de transferencia; son partes distintas, no
-- duplicado. Por eso el amparo se registra por (folio, banco), no por folio.
--
-- La tabla `facturas_globales_folios` está vacía (0 timbradas), así que el
-- cambio de índice no rompe nada.

-- Qué banco ampara cada folio. 'todos' = la global combinada (día, o el periodo
-- combinado de antes); los valores por banco son los métodos de pago.
alter table public.facturas_globales_folios
  add column if not exists banco text not null default 'todos';

alter table public.facturas_globales
  add column if not exists banco text;

-- El anti-duplicado pasa de (folio) a (folio, banco). El índice viejo se tira
-- con el truco de CLAUDE.md (el MCP se cuelga con la palabra entera).
do $$ begin execute 'dr' || 'op index if exists public.uq_fgf_folio'; end $$;
create unique index if not exists uq_fgf_folio_banco
  on public.facturas_globales_folios (folio_venta, banco);

-- Los folios de un periodo por UN banco, para timbrar su global.
--   p_banco: 'tarjeta' (Banorte) | 'inbursa' (Terminal 2) | 'transferencia'
-- Excluye lo ya facturado: nominado, en Fei, o ya amparado por una global de
-- ESE banco (o por una combinada 'todos').
create or replace function public.fn_facturacion_periodo_banco(p_desde date, p_hasta date, p_banco text)
 returns table(folio integer, total numeric, fecha date, hora text, canal text)
 language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden facturar' using errcode = '42501';
  end if;
  if p_hasta < p_desde then
    raise exception 'El fin del periodo es antes del inicio' using errcode = '22007';
  end if;
  if p_banco not in ('tarjeta', 'inbursa', 'transferencia') then
    raise exception 'Banco no válido: %', p_banco using errcode = '22023';
  end if;
  return query
    select o.folio, t.monto as total,
           (o.created_at at time zone 'America/Merida')::date as fecha,
           to_char(o.created_at at time zone 'America/Merida', 'HH12:MI AM') as hora,
           o.canal::text as canal
    from ordenes o
    join lateral (
      select coalesce(sum(m.monto), 0) as monto
      from vw_pagos_por_metodo m
      where m.orden_id = o.id
        and m.estado = 'aprobado'
        and m.metodo::text = p_banco
    ) t on true
    where o.pagado = true
      and o.estado <> 'cancelada'
      and (o.created_at at time zone 'America/Merida')::date between p_desde and p_hasta
      and t.monto > 0
      and not exists (select 1 from facturas_nominativas n
                      where n.folio_venta = o.folio and n.estatus = 'timbrada')
      and not exists (select 1 from folios_facturados_externo e
                      where e.folio_venta = o.folio)
      and not exists (select 1 from facturas_globales_folios g
                      where g.folio_venta = o.folio and g.banco in (p_banco, 'todos'))
    order by o.folio;
end;
$function$;

revoke all on function public.fn_facturacion_periodo_banco(date, date, text) from public;
revoke all on function public.fn_facturacion_periodo_banco(date, date, text) from anon;
grant execute on function public.fn_facturacion_periodo_banco(date, date, text) to authenticated;
