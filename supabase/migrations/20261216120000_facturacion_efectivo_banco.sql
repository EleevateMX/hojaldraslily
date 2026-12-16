-- Facturación: EFECTIVO como un banco más, timbrable por periodo.
--
-- Hasta hoy la global por periodo se timbraba separada por Terminal 1 (Banorte),
-- Terminal 2 (Inbursa) y Transferencia; el EFECTIVO solo se declaraba como un
-- «Monto manual» (un bulto, sin amparar folios) desde «Desglose por método». La
-- casa lo pidió: que el efectivo se pueda VER y TIMBRAR por periodo igual que las
-- terminales —folio por folio, con su amparo—, eligiendo el rango (del 7 al 11,
-- del 1 al 8, …) y el banco «Efectivo».
--
-- Tres funciones cambian, nada de estructura (solo cuerpo), misma firma:
--
--   1. fn_facturacion_periodo_banco  — acepta 'efectivo' como banco. Lo demás ya
--      era dinámico (suma la parte de ese método con vw_pagos_por_metodo y excluye
--      lo ya amparado con g.banco in (p_banco,'todos')), así que con sumar
--      'efectivo' a la lista de válidos queda.
--
--   2. fn_facturacion_resumen_por_banco — incluye el renglón de EFECTIVO en la
--      tabla «Por banco» y vuelve el «facturado» POR MÉTODO: un folio mixto
--      (parte efectivo, parte tarjeta) cuenta su amparo de efectivo contra el
--      renglón de efectivo y el de tarjeta contra el de tarjeta, no en bloque.
--      Antes el amparo se miraba a nivel folio (sin banco), lo que con el efectivo
--      —el método que más se mezcla— habría marcado como «facturado» la parte de
--      tarjeta de un folio en cuanto se timbrara su efectivo.
--
--   3. fn_facturacion_resumen_periodo — los 4 números de arriba se calculan ahora
--      a nivel PARTE (como la tabla por banco), incluyendo efectivo y con el mismo
--      «facturado» por método, para que el encabezado reconcilie exactamente con
--      la tabla por banco (encabezado = suma de los renglones).
--
-- El amparo de nominativa y de folios_facturados_externo sigue siendo a nivel
-- folio (nominar un folio lo saca entero de la global; externo igual).

create or replace function public.fn_facturacion_periodo_banco(p_desde date, p_hasta date, p_banco text)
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
  if p_banco not in ('tarjeta', 'inbursa', 'transferencia', 'efectivo') then
    raise exception 'Banco no valido: %', p_banco using errcode = '22023';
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

create or replace function public.fn_facturacion_resumen_por_banco(p_desde date, p_hasta date)
 returns table(metodo text, ventas numeric, facturado numeric, para_global numeric)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden ver el resumen' using errcode = '42501';
  end if;
  if p_hasta < p_desde then
    raise exception 'El fin del periodo es antes del inicio' using errcode = '22007';
  end if;
  return query
  with partes as (
    select m.metodo::text as metodo, m.monto,
           (exists (select 1 from facturas_nominativas n where n.folio_venta = o.folio and n.estatus = 'timbrada')
             or exists (select 1 from facturas_globales_folios g where g.folio_venta = o.folio and g.banco in (m.metodo::text, 'todos'))
             or exists (select 1 from folios_facturados_externo e where e.folio_venta = o.folio)) as ya_fact
    from ordenes o
    join vw_pagos_por_metodo m on m.orden_id = o.id
    where o.pagado = true
      and o.estado <> 'cancelada'
      and coalesce(o.es_demo, false) = false
      and (o.created_at at time zone 'America/Merida')::date between p_desde and p_hasta
      and m.estado = 'aprobado'
      and m.metodo::text in ('tarjeta', 'inbursa', 'transferencia', 'efectivo')
  )
  select p.metodo,
         coalesce(sum(p.monto), 0)::numeric,
         coalesce(sum(p.monto) filter (where p.ya_fact), 0)::numeric,
         coalesce(sum(p.monto) filter (where not p.ya_fact), 0)::numeric
  from partes p
  group by p.metodo
  order by case p.metodo when 'tarjeta' then 1 when 'inbursa' then 2 when 'transferencia' then 3 when 'efectivo' then 4 else 5 end;
end;
$function$;

create or replace function public.fn_facturacion_resumen_periodo(p_desde date, p_hasta date)
 returns table(folios_periodo integer, total_ventas numeric, total_facturado numeric, total_global numeric)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden ver el resumen' using errcode = '42501';
  end if;
  if p_hasta < p_desde then
    raise exception 'El fin del periodo es antes del inicio' using errcode = '22007';
  end if;
  return query
  with partes as (
    select o.folio, m.metodo::text as metodo, m.monto,
           (exists (select 1 from facturas_nominativas n where n.folio_venta = o.folio and n.estatus = 'timbrada')
             or exists (select 1 from facturas_globales_folios g where g.folio_venta = o.folio and g.banco in (m.metodo::text, 'todos'))
             or exists (select 1 from folios_facturados_externo e where e.folio_venta = o.folio)) as ya_fact
    from ordenes o
    join vw_pagos_por_metodo m on m.orden_id = o.id
    where o.pagado = true
      and o.estado <> 'cancelada'
      and coalesce(o.es_demo, false) = false
      and (o.created_at at time zone 'America/Merida')::date between p_desde and p_hasta
      and m.estado = 'aprobado'
      and m.metodo::text in ('tarjeta', 'inbursa', 'transferencia', 'efectivo')
  )
  select count(distinct folio)::integer,
         coalesce(sum(monto), 0)::numeric,
         coalesce(sum(monto) filter (where ya_fact), 0)::numeric,
         coalesce(sum(monto) filter (where not ya_fact), 0)::numeric
  from partes;
end;
$function$;
