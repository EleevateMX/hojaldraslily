-- Historial COMPLETO de ventas para la caja, no solo el turno abierto.
--
-- La casa lo pidió: desde la caja «Todavía no hay ventas en este turno» era un
-- callejón sin salida —no se podían ver las ventas de ayer ni de días
-- anteriores si el turno de hoy aún estaba vacío—. Esto lista TODAS las ventas
-- por rango de fecha (en Mérida), de solo lectura.
--
-- Mismas columnas que fn_ventas_del_turno para reusar la misma tarjeta en la
-- pantalla; la diferencia es que cruza todos los cortes y filtra por fecha. No
-- cancela ni modifica —eso sigue siendo solo del turno actual (el servidor lo
-- rechaza en otros cortes)—; aquí solo se mira y se reimprime.

create or replace function public.fn_ventas_historial(
  p_desde date default null,
  p_hasta date default null,
  p_limite integer default 500
)
returns table(
  id uuid, folio integer, created_at timestamptz, total numeric,
  metodo_pago metodo_pago, canal canal_orden, pagado boolean, estado estado_orden,
  cancelada_motivo text, modificada_en timestamptz, items jsonb
)
language sql
stable
security definer
set search_path to 'public'
as $$
  select o.id, o.folio, o.created_at, o.total, o.metodo_pago, o.canal,
         o.pagado, o.estado, o.cancelada_motivo, o.modificada_en,
         coalesce((
           select jsonb_agg(jsonb_build_object(
             'nombre', p.nombre, 'cantidad', oi.cantidad, 'precio', oi.precio_unitario
           ) order by oi.id)
           from orden_items oi join productos p on p.id = oi.producto_id
           where oi.orden_id = o.id
         ), '[]'::jsonb) as items
  from ordenes o
  where coalesce(o.es_demo, false) = false
    -- Lo que de verdad pasó: cobrado, o cancelado, o modificado. Un borrador
    -- sin cobrar no es una venta.
    and (o.pagado or o.estado = 'cancelada' or o.modificada_en is not null)
    and (p_desde is null or (o.created_at at time zone 'America/Merida')::date >= p_desde)
    and (p_hasta is null or (o.created_at at time zone 'America/Merida')::date <= p_hasta)
  order by o.created_at desc
  limit greatest(1, least(coalesce(p_limite, 500), 2000))
$$;

revoke all on function public.fn_ventas_historial(date, date, integer) from public;
revoke all on function public.fn_ventas_historial(date, date, integer) from anon;
grant execute on function public.fn_ventas_historial(date, date, integer) to authenticated, service_role;
