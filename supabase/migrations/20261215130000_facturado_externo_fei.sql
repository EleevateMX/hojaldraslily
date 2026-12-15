-- Marca «facturada aparte (Fei)» por folio, para sacarla del global de ContaDigital.
--
-- ContaDigital manda. Mientras se gastan los timbres de Fei, algunos folios se
-- facturan en Fei (fuera del sistema). El global del periodo factura la parte de
-- TARJETA de cada folio, así que si no supiera de lo de Fei los volvería a
-- cobrar: doble factura del mismo folio. Esta marca los identifica y el global
-- deja de contarlos, igual que ya hace con un folio nominado o amparado.
--
-- La unidad es el FOLIO (como el corte y como nominativas/globales ya lo usan):
-- exacto y reversible. Reusa `folio_venta`, el mismo nombre de columna que
-- `facturas_nominativas` y `facturas_globales_folios`.

create table if not exists public.folios_facturados_externo (
  folio_venta   integer primary key,
  sistema       text not null default 'fei',
  uuid_externo  text,
  folio_externo text,
  marcado_por   uuid,
  marcado_at    timestamptz not null default now()
);

-- Solo se llega por funciones definer (como las demás tablas fiscales).
alter table public.folios_facturados_externo enable row level security;

-- Marca un folio como facturado aparte (Fei). Lo saca del global.
create or replace function public.fn_folio_facturar_externo(
  p_folio integer,
  p_sistema text default 'fei',
  p_uuid text default null,
  p_folio_externo text default null
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_orden ordenes%rowtype;
  v_tarjeta numeric;
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden marcar facturación externa' using errcode = '42501';
  end if;
  select o.* into v_orden from ordenes o
    where o.folio = p_folio and o.pagado = true and o.estado <> 'cancelada'
    limit 1;
  if not found then
    raise exception 'El folio % no existe, no está pagado o está cancelado', p_folio using errcode = '22023';
  end if;
  if exists (select 1 from facturas_nominativas n where n.folio_venta = p_folio and n.estatus = 'timbrada') then
    raise exception 'El folio % ya tiene factura nominativa en ContaDigital', p_folio using errcode = '22023';
  end if;
  if exists (select 1 from facturas_globales_folios g where g.folio_venta = p_folio) then
    raise exception 'El folio % ya está amparado por una factura global', p_folio using errcode = '22023';
  end if;
  insert into folios_facturados_externo (folio_venta, sistema, uuid_externo, folio_externo, marcado_por)
    values (p_folio,
            coalesce(nullif(trim(p_sistema), ''), 'fei'),
            nullif(trim(p_uuid), ''),
            nullif(trim(p_folio_externo), ''),
            auth.uid())
    on conflict (folio_venta) do update
      set sistema = excluded.sistema,
          uuid_externo = excluded.uuid_externo,
          folio_externo = excluded.folio_externo,
          marcado_por = excluded.marcado_por,
          marcado_at = now();
  select coalesce(sum(m.monto), 0) into v_tarjeta from vw_pagos_por_metodo m
    where m.orden_id = v_orden.id and m.estado = 'aprobado'
      and m.metodo::text in ('tarjeta', 'inbursa');
  return jsonb_build_object('folio', p_folio, 'estado', 'fei', 'total_tarjeta', v_tarjeta);
end;
$function$;

-- Quita la marca (volvió a ContaDigital, o fue error).
create or replace function public.fn_folio_desfacturar_externo(p_folio integer)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden quitar la marca' using errcode = '42501';
  end if;
  delete from folios_facturados_externo where folio_venta = p_folio;
  return jsonb_build_object('folio', p_folio, 'estado', 'sin_facturar');
end;
$function$;

-- Conciliación de un periodo, FOLIO por FOLIO, con su método y su estado de
-- facturación. Es lo que la contadora ve para marcar lo de Fei y vigilar que
-- todo lo de terminal quede facturado.
create or replace function public.fn_conciliacion_periodo(p_desde date, p_hasta date)
returns table(
  folio integer,
  fecha date,
  hora text,
  canal text,
  total numeric,
  total_tarjeta numeric,
  metodos text,
  estado text
)
language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden ver la conciliación' using errcode = '42501';
  end if;
  if p_hasta < p_desde then
    raise exception 'El fin del periodo es antes del inicio' using errcode = '22007';
  end if;
  return query
  with base as (
    select o.id, o.folio, o.total, o.canal,
           (o.created_at at time zone 'America/Merida')::date as f,
           to_char(o.created_at at time zone 'America/Merida', 'HH12:MI AM') as h
    from ordenes o
    where o.pagado = true
      and o.estado <> 'cancelada'
      and coalesce(o.es_demo, false) = false
      and (o.created_at at time zone 'America/Merida')::date between p_desde and p_hasta
  )
  select b.folio,
         b.f,
         b.h,
         b.canal::text,
         b.total,
         coalesce((select sum(m.monto) from vw_pagos_por_metodo m
                   where m.orden_id = b.id and m.estado = 'aprobado'
                     and m.metodo::text in ('tarjeta', 'inbursa')), 0)::numeric,
         coalesce((select string_agg(distinct m.metodo::text, ', ') from vw_pagos_por_metodo m
                   where m.orden_id = b.id and m.estado = 'aprobado'), '—'),
         case
           when exists (select 1 from facturas_nominativas n where n.folio_venta = b.folio and n.estatus = 'timbrada') then 'nominativa'
           when exists (select 1 from facturas_globales_folios g where g.folio_venta = b.folio) then 'global'
           when exists (select 1 from folios_facturados_externo e where e.folio_venta = b.folio) then 'fei'
           else 'sin_facturar'
         end
  from base b
  order by b.folio;
end;
$function$;

-- El global del DÍA ahora también salta los folios facturados en Fei.
create or replace function public.fn_facturacion_dia(p_fecha date)
 returns table(folio integer, total numeric, hora text, canal text)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if not fn_es_staff() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo el personal puede consultar la facturación del día' using errcode = '42501';
  end if;
  return query
    select o.folio, t.monto_tarjeta as total,
           to_char(o.created_at at time zone 'America/Merida', 'HH12:MI AM') as hora,
           o.canal::text as canal
    from ordenes o
    join lateral (
      select coalesce(sum(m.monto), 0) as monto_tarjeta
      from vw_pagos_por_metodo m
      where m.orden_id = o.id
        and m.estado = 'aprobado'
        and m.metodo::text in ('tarjeta', 'inbursa')
    ) t on true
    where o.pagado = true
      and o.estado <> 'cancelada'
      and (o.created_at at time zone 'America/Merida')::date = p_fecha
      and t.monto_tarjeta > 0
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
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden facturar' using errcode = '42501';
  end if;
  if p_hasta < p_desde then
    raise exception 'El fin del periodo es antes del inicio' using errcode = '22007';
  end if;
  return query
    select o.folio, t.monto_tarjeta as total,
           (o.created_at at time zone 'America/Merida')::date as fecha,
           to_char(o.created_at at time zone 'America/Merida', 'HH12:MI AM') as hora,
           o.canal::text as canal
    from ordenes o
    join lateral (
      select coalesce(sum(m.monto), 0) as monto_tarjeta
      from vw_pagos_por_metodo m
      where m.orden_id = o.id
        and m.estado = 'aprobado'
        and m.metodo::text in ('tarjeta', 'inbursa')
    ) t on true
    where o.pagado = true
      and o.estado <> 'cancelada'
      and (o.created_at at time zone 'America/Merida')::date between p_desde and p_hasta
      and t.monto_tarjeta > 0
      and not exists (select 1 from facturas_nominativas n
                      where n.folio_venta = o.folio and n.estatus = 'timbrada')
      and not exists (select 1 from facturas_globales_folios g
                      where g.folio_venta = o.folio)
      and not exists (select 1 from folios_facturados_externo e
                      where e.folio_venta = o.folio)
    order by o.folio;
end;
$function$;

-- Candados (CLAUDE.md §5): un grant suma, no quita. Cerrar public y anon, y
-- otorgar a authenticated; la seguridad real es `fn_puede_facturar()` adentro.
revoke all on function public.fn_folio_facturar_externo(integer, text, text, text) from public;
revoke all on function public.fn_folio_facturar_externo(integer, text, text, text) from anon;
revoke all on function public.fn_folio_desfacturar_externo(integer) from public;
revoke all on function public.fn_folio_desfacturar_externo(integer) from anon;
revoke all on function public.fn_conciliacion_periodo(date, date) from public;
revoke all on function public.fn_conciliacion_periodo(date, date) from anon;
grant execute on function public.fn_folio_facturar_externo(integer, text, text, text) to authenticated;
grant execute on function public.fn_folio_desfacturar_externo(integer) to authenticated;
grant execute on function public.fn_conciliacion_periodo(date, date) to authenticated;
