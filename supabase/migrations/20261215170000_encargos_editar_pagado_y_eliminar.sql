-- Encargos: editar TODO (aun pagado) y ELIMINAR con «Eliminado por» -----------
--
-- La casa (15/12) pidió dos cosas sobre la pantalla de Encargos:
--
--  1. «Editar» debe dejar cambiar TODO —también lo que lleva— aunque el encargo
--     ya esté pagado o no tenga anticipo. Hasta hoy un pagado solo dejaba tocar
--     los datos (nombre, hora, nota). Decisión de la casa: editar un pagado
--     cambia el encargo SIN ajustar la venta ya registrada —el corte y el
--     inventario se quedan con el pedido viejo—; es un cambio del papel del
--     encargo, no una devolución. Por eso aquí solo se relaja el candado de
--     `fn_encargo_editar` para que acepte 'pagado'; NO toca la orden.
--
--  2. Poder ELIMINAR un encargo y que se vaya al Historial diciendo «Eliminado
--     por <cajero>». Es como Cancelar, pero guardando QUIÉN. Y, a diferencia de
--     Cancelar, también se puede eliminar un PAGADO: eso SÍ devuelve —el dinero
--     sale del corte y el pan vuelve al inventario—, así que exige PIN de
--     gerencia y solo del turno actual (reusa `fn_cancelar_orden`, que valida
--     rol y corte abierto). Un no-pagado no toca dinero: no pide PIN.
--
-- El «quién» se toma de la sesión (auth.uid() -> empleados.nombre), igual que
-- `empacado_por`: la pantalla no manda el nombre, lo pone el servidor.

alter table public.encargos
  add column if not exists eliminado_por text,
  add column if not exists eliminado_at  timestamptz;

-- 1) Editar acepta ahora 'apartado' Y 'pagado' (lo demás —entregado, cancelado,
--    no_vino— está cerrado y no se edita). El cuerpo es el mismo: reemplaza los
--    renglones y los datos. En un pagado no se recalcula la venta a propósito.
create or replace function public.fn_encargo_editar(
  p_encargo_id uuid,
  p_cliente text,
  p_items jsonb,
  p_telefono text default null,
  p_fecha_entrega date default null,
  p_hora_entrega text default null,
  p_nota text default null
) returns void
language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_estado text; v_item jsonb; v_n int := 0; v_precio numeric;
begin
  if fn_rol_staff() is null then
    raise exception 'Solo el personal puede editar encargos.';
  end if;
  if length(trim(coalesce(p_cliente, ''))) < 2 then
    raise exception 'Falta el nombre de quien encarga.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El encargo no lleva nada.';
  end if;

  select estado into v_estado from encargos where id = p_encargo_id for update;
  if v_estado is null then
    raise exception 'Ese encargo no existe.';
  end if;
  -- Antes solo 'apartado'. La casa pidió poder corregir también un pagado
  -- (cambió lo que lleva, se equivocaron de sabor). Un pagado cambia el
  -- encargo, no la venta: el corte y el inventario no se mueven aquí.
  if v_estado not in ('apartado','pagado') then
    raise exception 'Solo se edita un encargo apartado o pagado (esta %).', v_estado;
  end if;

  update encargos
     set cliente = trim(p_cliente),
         telefono = nullif(trim(coalesce(p_telefono, '')), ''),
         fecha_entrega = p_fecha_entrega,
         hora_entrega = nullif(trim(coalesce(p_hora_entrega, '')), ''),
         nota = nullif(trim(coalesce(p_nota, '')), ''),
         updated_at = now()
   where id = p_encargo_id;

  delete from encargo_items where encargo_id = p_encargo_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if coalesce((v_item->>'cantidad')::int, 0) > 0 then
      select precio into v_precio from productos
       where id = (v_item->>'producto_id')::uuid and activo;
      if v_precio is null then
        raise exception 'Ese producto ya no esta a la venta.';
      end if;
      insert into encargo_items (encargo_id, producto_id, cantidad, precio_unitario)
      values (p_encargo_id, (v_item->>'producto_id')::uuid, (v_item->>'cantidad')::int, v_precio);
      v_n := v_n + 1;
    end if;
  end loop;
  if v_n = 0 then
    raise exception 'Todos los renglones venian en cero.';
  end if;
end;
$function$;

-- 2) Eliminar: como cancelar pero guardando «Eliminado por <cajero>». Un pagado
--    devuelve (dinero fuera del corte, pan al inventario) con PIN de gerencia y
--    solo del turno actual; un no-pagado solo se cierra.
create or replace function public.fn_encargo_eliminar(
  p_encargo_id uuid,
  p_autorizado_por uuid default null,
  p_motivo text default null
) returns void
language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_estado text; v_orden uuid; v_quien text;
begin
  if fn_rol_staff() is null then
    raise exception 'Solo el personal puede eliminar encargos.';
  end if;

  select estado, orden_id into v_estado, v_orden
    from encargos where id = p_encargo_id for update;
  if v_estado is null then raise exception 'Ese encargo no existe.'; end if;
  if v_estado in ('cancelado','entregado','no_vino') then
    raise exception 'Ese encargo ya está cerrado (esta %).', v_estado;
  end if;

  -- Quién elimina: el cajero de la sesión, como empacado_por/creado_por.
  select e.nombre into v_quien
    from empleados e where e.auth_user_id = auth.uid() and e.activo limit 1;

  if v_estado = 'pagado' then
    -- Devuelve de verdad: fn_cancelar_orden valida gerencia (PIN) y que el
    -- corte siga abierto, revierte el pago del corte y deja la orden cancelada
    -- (el pan vuelve solo, porque el inventario se calcula de las pagadas).
    if v_orden is null then
      raise exception 'Ese encargo pagado no tiene venta ligada; no se puede devolver desde aquí.';
    end if;
    perform fn_cancelar_orden(v_orden, coalesce(nullif(btrim(p_motivo),''), 'Encargo eliminado'), p_autorizado_por);
  end if;

  update encargos
     set estado = 'cancelado',
         eliminado_por = v_quien,
         eliminado_at = now(),
         nota = nullif(
           trim(coalesce(nota, '')
             || ' · Eliminado'
             || case when v_quien is not null then ' por ' || v_quien else '' end
             || case when coalesce(btrim(p_motivo),'') <> '' then ': ' || btrim(p_motivo) else '' end),
           ''),
         updated_at = now()
   where id = p_encargo_id;
end;
$function$;

-- Candados (regla del repo: un grant no quita, suma; se cierra a public/anon y
-- se abre solo a authenticated, que es quien entra con PIN).
revoke all on function public.fn_encargo_eliminar(uuid,uuid,text) from public;
revoke all on function public.fn_encargo_eliminar(uuid,uuid,text) from anon;
grant execute on function public.fn_encargo_eliminar(uuid,uuid,text) to authenticated;
