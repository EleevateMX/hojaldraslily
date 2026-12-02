-- «No vino»: cerrar un encargo cuyo cliente NO se presentó, SIN borrarlo.
--
-- La casa lo pidió: «Cancelar» se sentía como borrar, y un no-show hay que
-- poder volver a verlo (el cliente se confundió de día, o se anotó mal la
-- fecha). Es un estado PROPIO, distinto de 'cancelado', para que en el
-- historial se lea «No vino» y se distinga de una cancelación de verdad. Ni
-- 'cancelado' ni 'no_vino' borran la fila: las dos quedan en el historial.
--
-- Libera el inventario solo, igual que 'cancelado': las existencias cuentan
-- los apartados con `estado='apartado'` (fn_existencias_por_molde, _por_sabor,
-- _del_dia), así que al dejar de serlo el pan vuelve a quedar libre. No toca
-- ningún trigger.

-- 1) El estado nuevo en el check. Hay que tirar el viejo y poner el nuevo con
--    todos los valores; la palabra va partida ('dr'||'op') porque el filtro de
--    texto del MCP se cuelga con ella entera (ver CLAUDE.md §«Este entorno»).
do $$
begin
  execute 'alter table public.encargos ' || 'dr' || 'op constraint encargos_estado_check';
end;
$$;

alter table public.encargos add constraint encargos_estado_check
  check (estado = any (array['apartado','pagado','entregado','cancelado','no_vino']));

-- 2) La función. Marca 'no_vino' y deja la razón con la fecha en la nota. Solo
--    desde 'apartado': un 'pagado' ya tiene dinero del cliente —eso no se
--    cierra como un no-show— y uno ya cerrado no se vuelve a tocar.
create or replace function public.fn_encargo_no_vino(p_encargo_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_estado text;
begin
  if fn_rol_staff() is null then
    raise exception 'Solo el personal puede marcar un encargo.';
  end if;
  select estado into v_estado from encargos where id = p_encargo_id;
  if v_estado is null then
    raise exception 'Ese encargo no existe.';
  end if;
  if v_estado = 'pagado' then
    raise exception 'Ese encargo ya se cobró: no se marca como no vino.';
  end if;
  if v_estado <> 'apartado' then
    raise exception 'Ese encargo ya no está apartado (está %).', v_estado;
  end if;
  update encargos
     set estado = 'no_vino',
         nota = trim(coalesce(nota, '') || ' · No vino (' ||
                to_char((now() at time zone 'America/Merida'), 'DD/MM') || ')'),
         updated_at = now()
   where id = p_encargo_id;
end;
$$;

revoke all on function public.fn_encargo_no_vino(uuid) from public;
revoke all on function public.fn_encargo_no_vino(uuid) from anon;
grant execute on function public.fn_encargo_no_vino(uuid) to authenticated, service_role;
