-- Resumen del global por periodo (4 números) e inclusión de TRANSFERENCIAS.
--
-- La casa (15/12) quiere ver el global como:
--   Folios del periodo | Total de ventas | Total facturado | Factura global
-- donde «Total de ventas» = todo lo cobrado por TERMINAL (tarjeta + inbursa) Y
-- TRANSFERENCIA (el efectivo se declara aparte), y «Factura global» = total de
-- ventas − lo ya facturado (nominado, amparado por otro global, o marcado en Fei).
--
-- Por eso el global ahora también ampara TRANSFERENCIAS, no solo tarjeta. El
-- efectivo sigue fuera (se declara por el monto manual).

-- El resumen de 4 números de un periodo.
create or replace function public.fn_facturacion_resumen_periodo(p_desde date, p_hasta date)
returns table(
  folios_periodo integer,
  total_ventas numeric,
  total_facturado numeric,
  total_global numeric
)
language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden ver el resumen' using errcode = '42501';
  end if;
  if p_hasta < p_desde then
    raise exception 'El fin del periodo es antes del inicio' using errcode = '22007';
  end if;
  return query
  with base as (
    select o.id, o.folio,
           coalesce((select sum(m.monto) from vw_pagos_por_metodo m
                     where m.orden_id = o.id and m.estado = 'aprobado'
                       and m.metodo::text in ('tarjeta', 'inbursa', 'transferencia')), 0) as facturable,
           (exists (select 1 from facturas_nominativas n where n.folio_venta = o.folio and n.estatus = 'timbrada')
             or exists (select 1 from facturas_globales_folios g where g.folio_venta = o.folio)
             or exists (select 1 from folios_facturados_externo e where e.folio_venta = o.folio)) as ya_fact
    from ordenes o
    where o.pagado = true
      and o.estado <> 'cancelada'
      and coalesce(o.es_demo, false) = false
      and (o.created_at at time zone 'America/Merida')::date between p_desde and p_hasta
  )
  select count(*) filter (where facturable > 0)::integer,
         coalesce(sum(facturable), 0)::numeric,
         coalesce(sum(facturable) filter (where ya_fact), 0)::numeric,
         coalesce(sum(facturable) filter (where not ya_fact), 0)::numeric
  from base;
end;
$function$;

-- El global del DÍA ahora ampara tarjeta + inbursa + TRANSFERENCIA.
create or replace function public.fn_facturacion_dia(p_fecha date)
 returns table(folio integer, total numeric, hora text, canal text)
 language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not fn_es_staff() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo el personal puede consultar la facturacion del dia' using errcode = '42501';
  end if;
  return query
    select o.folio, t.facturable as total,
           to_char(o.created_at at time zone 'America/Merida', 'HH12:MI AM') as hora,
           o.canal::text as canal
    from ordenes o
    join lateral (
      select coalesce(sum(m.monto), 0) as facturable
      from vw_pagos_por_metodo m
      where m.orden_id = o.id
        and m.estado = 'aprobado'
        and m.metodo::text in ('tarjeta', 'inbursa', 'transferencia')
    ) t on true
    where o.pagado = true
      and o.estado <> 'cancelada'
      and (o.created_at at time zone 'America/Merida')::date = p_fecha
      and t.facturable > 0
      and not exists (select 1 from facturas_nominativas n
                      where n.folio_venta = o.folio and n.estatus = 'timbrada')
      and not exists (select 1 from facturas_globales_folios g
                      where g.folio_venta = o.folio)
      and not exists (select 1 from folios_facturados_externo e
                      where e.folio_venta = o.folio)
    order by o.folio;
end;
$function$;

-- El global del PERIODO, igual.
create or replace function public.fn_facturacion_periodo(p_desde date, p_hasta date)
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
  return query
    select o.folio, t.facturable as total,
           (o.created_at at time zone 'America/Merida')::date as fecha,
           to_char(o.created_at at time zone 'America/Merida', 'HH12:MI AM') as hora,
           o.canal::text as canal
    from ordenes o
    join lateral (
      select coalesce(sum(m.monto), 0) as facturable
      from vw_pagos_por_metodo m
      where m.orden_id = o.id
        and m.estado = 'aprobado'
        and m.metodo::text in ('tarjeta', 'inbursa', 'transferencia')
    ) t on true
    where o.pagado = true
      and o.estado <> 'cancelada'
      and (o.created_at at time zone 'America/Merida')::date between p_desde and p_hasta
      and t.facturable > 0
      and not exists (select 1 from facturas_nominativas n
                      where n.folio_venta = o.folio and n.estatus = 'timbrada')
      and not exists (select 1 from facturas_globales_folios g
                      where g.folio_venta = o.folio)
      and not exists (select 1 from folios_facturados_externo e
                      where e.folio_venta = o.folio)
    order by o.folio;
end;
$function$;

revoke all on function public.fn_facturacion_resumen_periodo(date, date) from public;
revoke all on function public.fn_facturacion_resumen_periodo(date, date) from anon;
grant execute on function public.fn_facturacion_resumen_periodo(date, date) to authenticated;
