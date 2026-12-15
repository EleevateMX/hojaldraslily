-- El resumen del global por periodo, SEPARADO POR BANCO.
--
-- La casa (15/12): el global se va a facturar por banco, así que hay que poder
-- separar Banorte (Terminal 1 · tarjeta), Inbursa (Terminal 2) y Transferencia.
-- Para cada banco: cuánto se vendió, cuánto ya está facturado (nominado, en un
-- global, o marcado en Fei) y cuánto va al global.
--
-- Una nota mixta (parte tarjeta, parte transferencia) reparte cada parte a su
-- banco; si está marcada como facturada, se descuenta de los dos.

create or replace function public.fn_facturacion_resumen_por_banco(p_desde date, p_hasta date)
returns table(
  metodo text,
  ventas numeric,
  facturado numeric,
  para_global numeric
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
  with partes as (
    select m.metodo::text as metodo, m.monto,
           (exists (select 1 from facturas_nominativas n where n.folio_venta = o.folio and n.estatus = 'timbrada')
             or exists (select 1 from facturas_globales_folios g where g.folio_venta = o.folio)
             or exists (select 1 from folios_facturados_externo e where e.folio_venta = o.folio)) as ya_fact
    from ordenes o
    join vw_pagos_por_metodo m on m.orden_id = o.id
    where o.pagado = true
      and o.estado <> 'cancelada'
      and coalesce(o.es_demo, false) = false
      and (o.created_at at time zone 'America/Merida')::date between p_desde and p_hasta
      and m.estado = 'aprobado'
      and m.metodo::text in ('tarjeta', 'inbursa', 'transferencia')
  )
  select p.metodo,
         coalesce(sum(p.monto), 0)::numeric,
         coalesce(sum(p.monto) filter (where p.ya_fact), 0)::numeric,
         coalesce(sum(p.monto) filter (where not p.ya_fact), 0)::numeric
  from partes p
  group by p.metodo
  order by case p.metodo when 'tarjeta' then 1 when 'inbursa' then 2 when 'transferencia' then 3 else 4 end;
end;
$function$;

revoke all on function public.fn_facturacion_resumen_por_banco(date, date) from public;
revoke all on function public.fn_facturacion_resumen_por_banco(date, date) from anon;
grant execute on function public.fn_facturacion_resumen_por_banco(date, date) to authenticated;
