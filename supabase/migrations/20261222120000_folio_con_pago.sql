-- Buscar un FOLIO y ver su total y CON QUÉ SE PAGÓ, parte por parte.
--
-- La contadora lo pidió para facturación: teclear un folio y saber su total y
-- su(s) método(s) de pago. Un pago MIXTO (parte efectivo, parte tarjeta) sale
-- como VARIOS renglones —uno por método con su importe—, igual que la global
-- por banco, que es lo exacto para reconciliar.
--
-- Reusa el mismo `vw_pagos_por_metodo` probado que ya usan la global por banco
-- y el desglose; aquí solo se filtra por el folio. Solo gerencia o contabilidad
-- (fn_puede_facturar), como el resto de facturación.
--
-- Devuelve UN RENGLÓN POR PARTE DE PAGO. Folio/fecha/total se repiten en cada
-- renglón (es la misma orden); la pantalla los agrupa. Un folio sin pago
-- aprobado (sin cobrar, o cancelado) devuelve un renglón con metodo/importe en
-- null, para que la pantalla pueda decir «existe pero no tiene pago vigente».

create or replace function public.fn_folio_con_pago(p_folio integer)
 returns table(
   folio integer,
   fecha date,
   hora text,
   canal text,
   total numeric,
   estado text,
   cancelada boolean,
   metodo text,
   importe numeric
 )
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden consultar' using errcode = '42501';
  end if;

  return query
    select o.folio,
           (o.created_at at time zone 'America/Merida')::date as fecha,
           to_char(o.created_at at time zone 'America/Merida', 'HH12:MI AM') as hora,
           o.canal::text as canal,
           o.total,
           o.estado::text as estado,
           (o.estado = 'cancelada') as cancelada,
           m.metodo::text as metodo,
           m.monto as importe
    from ordenes o
    left join vw_pagos_por_metodo m
      on m.orden_id = o.id and m.estado = 'aprobado'
    where o.folio = p_folio
    order by m.monto desc nulls last;
end;
$function$;

-- Un grant no quita, suma: cerrar PUBLIC y anon, y abrir solo a quien entra con
-- sesión (la función igual exige fn_puede_facturar adentro; el grant es la 2ª
-- capa). service_role se salta los grants.
revoke all on function public.fn_folio_con_pago(integer) from public;
revoke all on function public.fn_folio_con_pago(integer) from anon;
grant execute on function public.fn_folio_con_pago(integer) to authenticated;
