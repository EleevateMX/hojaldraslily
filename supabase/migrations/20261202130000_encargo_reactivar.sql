-- «Sí vino»: un encargo marcado «No vino» cuyo cliente al final SÍ llegó.
--
-- La casa lo pidió junto con «No vino»: el no-show se queda en el historial,
-- pero si el cliente regresa (se confundió de día, o por la lluvia no vino ese
-- día), hay que poder cobrarle. El cobro de encargo exige estado='apartado'
-- (fn_encargo_cobrar y fn_encargo_entregar_con_venta lo rechazan si no), así
-- que primero se reactiva a 'apartado' y luego se cobra por el MISMO camino de
-- siempre —sin tocar el camino del dinero—.
--
-- Vuelve a reservar el inventario (cuenta como apartado otra vez) y regresa a
-- pendientes; al cobrarlo pasa a entregado, con el rastro «No vino … · Sí vino
-- …» en la nota para saber qué ocurrió. Solo desde 'no_vino': un cancelado es
-- una cancelación de verdad, no un no-show que regresa.

create or replace function public.fn_encargo_reactivar(p_encargo_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_estado text;
begin
  if fn_rol_staff() is null then
    raise exception 'Solo el personal puede reactivar un encargo.';
  end if;
  select estado into v_estado from encargos where id = p_encargo_id;
  if v_estado is null then
    raise exception 'Ese encargo no existe.';
  end if;
  if v_estado <> 'no_vino' then
    raise exception 'Solo se reactiva un encargo marcado «No vino» (este está %).', v_estado;
  end if;
  update encargos
     set estado = 'apartado',
         nota = trim(coalesce(nota, '') || ' · Sí vino (' ||
                to_char((now() at time zone 'America/Merida'), 'DD/MM') || ')'),
         updated_at = now()
   where id = p_encargo_id;
end;
$$;

revoke all on function public.fn_encargo_reactivar(uuid) from public;
revoke all on function public.fn_encargo_reactivar(uuid) from anon;
grant execute on function public.fn_encargo_reactivar(uuid) to authenticated, service_role;
