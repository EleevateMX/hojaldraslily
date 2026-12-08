-- Desglose de ventas por METODO para un periodo, para contabilidad.
--
-- La casa (la contadora) lo pidio: antes de timbrar al SAT quiere ver, de un
-- rango de fechas, cuanto entro por cada forma de pago —efectivo, Terminal 1
-- (tarjeta Banorte), Terminal 2 (Inbursa) y transferencia— para saber QUE
-- timbrar conforme a sus ingresos. Es INFORMATIVO: no timbra nada, solo lee.
--
-- Ojo con el contexto: la factura global de hoy (fn_facturacion_dia /
-- fn_facturacion_periodo) ampara SOLO lo cobrado con tarjeta. El efectivo se
-- timbra aparte (hoy, por el «Monto manual»). Este desglose es justo lo que le
-- faltaba a la contadora para separar una cosa de la otra.
--
-- Las dos funciones son de solo lectura y van detras del mismo candado que
-- facturar: gerencia o contabilidad (fn_puede_facturar), o service_role.

-- 1) Cuanto entro por cada metodo en el periodo, con el rango de folios de ese
--    metodo. Usa vw_pagos_por_metodo, que ya reparte los pagos MIXTOS por su
--    parte (la parte en efectivo cuenta como efectivo y la de tarjeta como
--    tarjeta), para que un folio pagado mitad y mitad no infle ningun metodo.
create or replace function public.fn_ventas_desglose_periodo(p_desde date, p_hasta date)
returns table(metodo text, notas integer, importe numeric, primera_nota integer, ultima_nota integer)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden ver el desglose' using errcode = '42501';
  end if;
  if p_hasta < p_desde then
    raise exception 'El fin del periodo es antes del inicio' using errcode = '22007';
  end if;
  return query
    select m.metodo::text,
           count(distinct o.folio)::integer,
           sum(m.monto)::numeric,
           min(o.folio)::integer,
           max(o.folio)::integer
    from ordenes o
    join vw_pagos_por_metodo m on m.orden_id = o.id and m.estado = 'aprobado'
    where o.pagado = true
      and o.estado <> 'cancelada'
      and coalesce(o.es_demo, false) = false
      and (o.created_at at time zone 'America/Merida')::date between p_desde and p_hasta
    group by m.metodo
    order by sum(m.monto) desc;
end;
$function$;

-- 2) La cobertura del periodo: de que nota a que nota abarca, cuantas notas
--    son, el total de todos los ingresos (todos los metodos) y cuantas de esas
--    notas YA estan amparadas por una global o nominadas. Es lo que se enseña
--    al elegir las fechas del timbrado: «abarca de la nota #X a la #Y».
create or replace function public.fn_periodo_cobertura(p_desde date, p_hasta date)
returns table(primera_nota integer, ultima_nota integer, notas integer, total numeric,
              ya_amparadas integer, ya_nominadas integer)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden ver la cobertura' using errcode = '42501';
  end if;
  if p_hasta < p_desde then
    raise exception 'El fin del periodo es antes del inicio' using errcode = '22007';
  end if;
  return query
  with base as (
    select o.id, o.folio
    from ordenes o
    where o.pagado = true
      and o.estado <> 'cancelada'
      and coalesce(o.es_demo, false) = false
      and (o.created_at at time zone 'America/Merida')::date between p_desde and p_hasta
  )
  select min(b.folio)::integer,
         max(b.folio)::integer,
         count(*)::integer,
         coalesce((select sum(m.monto) from vw_pagos_por_metodo m
                   join base bb on bb.id = m.orden_id
                   where m.estado = 'aprobado'), 0)::numeric,
         (select count(*)::integer from base b2
            where exists (select 1 from facturas_globales_folios g where g.folio_venta = b2.folio)),
         (select count(*)::integer from base b3
            where exists (select 1 from facturas_nominativas n
                          where n.folio_venta = b3.folio and n.estatus = 'timbrada'))
  from base b;
end;
$function$;

revoke all on function public.fn_ventas_desglose_periodo(date, date) from public;
revoke all on function public.fn_ventas_desglose_periodo(date, date) from anon;
grant execute on function public.fn_ventas_desglose_periodo(date, date) to authenticated, service_role;

revoke all on function public.fn_periodo_cobertura(date, date) from public;
revoke all on function public.fn_periodo_cobertura(date, date) from anon;
grant execute on function public.fn_periodo_cobertura(date, date) to authenticated, service_role;
