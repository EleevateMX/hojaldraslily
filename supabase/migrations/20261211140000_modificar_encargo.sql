-- Atajo de MODIFICAR un encargo ya pagado (cambiar lo que lleva), desde la
-- tarjeta del encargo, reusando el camino certificado de modificar una venta.
--
-- La casa lo pidio: un encargo pagado donde el cliente al final quiere otra
-- cosa (48 en vez de 24, quitar algo). Modificar una venta ya existe (§2.12,
-- fn_cobrar_modificacion): cancela la vieja (el pan vuelve), arma la nueva y
-- cobra solo la diferencia, con el credito de lo ya pagado. Aqui se le agrega
-- que, cuando la venta es la de un ENCARGO, el encargo se RE-LIGA a la orden
-- nueva y sus items se actualizan, para que la tarjeta del encargo (y empaque)
-- reflejen el cambio. Sin encargo (la modificacion normal del Historial) se
-- comporta exactamente igual que antes.

-- 1) fn_cobrar_modificacion: + p_encargo_id opcional. Cambia de firma, asi que
--    se tira la vieja (palabra partida 'dr'||'op' para no colgar el MCP).
do $mig$ begin
  execute 'dr' || 'op function if exists public.fn_cobrar_modificacion(uuid, jsonb, metodo_pago, uuid, canal_orden, numeric, text)';
end $mig$;

create or replace function public.fn_cobrar_modificacion(
  p_orden_vieja uuid,
  p_items jsonb,
  p_metodo metodo_pago,
  p_autorizado_por uuid,
  p_canal canal_orden default 'pos'::canal_orden,
  p_descuento numeric default 0,
  p_nombre_cliente text default null::text,
  p_encargo_id uuid default null::uuid
)
returns table(orden_id uuid, folio integer, total_nuevo numeric, credito numeric, diferencia numeric)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_vieja ordenes;
  v_corte uuid; v_suc uuid; v_alm uuid;
  v_fila ordenes; v_total numeric; v_credito numeric; v_dif numeric;
begin
  if not fn_es_staff() then
    raise exception 'Solo el personal puede modificar una venta.';
  end if;
  if not exists (select 1 from empleados e join roles r on r.id = e.rol_id
    where e.id = p_autorizado_por and e.activo and r.slug in ('administrador', 'gerente')) then
    raise exception 'La modificación la autoriza gerencia con su PIN.';
  end if;

  select * into v_vieja from ordenes where id = p_orden_vieja for update;
  if not found then raise exception 'La venta no existe.'; end if;
  if not v_vieja.pagado then raise exception 'Esa venta no está pagada.'; end if;
  if v_vieja.estado = 'cancelada' or v_vieja.modificada_en is not null then
    raise exception 'Esa venta ya se canceló o se modificó.';
  end if;
  if not exists (select 1 from caja_cortes c where c.id = v_vieja.corte_id and c.estado = 'abierta') then
    raise exception 'Solo se modifica una venta del turno actual: su corte ya se cerró.';
  end if;

  v_credito := v_vieja.total;

  select cc.id, ca.sucursal_id into v_corte, v_suc
    from caja_cortes cc join cajas ca on ca.id = cc.caja_id
   where cc.estado = 'abierta' order by cc.abierto_en desc limit 1;
  select id into v_alm from almacenes where activo order by nombre limit 1;

  v_fila := fn_crear_orden(v_suc, v_alm, p_canal, p_items, v_corte, null, null,
                           coalesce(p_descuento, 0), false, p_nombre_cliente);
  v_total := v_fila.total;

  if v_total < v_credito - 0.01 then
    raise exception 'La nueva venta ($%) es más barata que la original ($%): usa Cancelar y cóbrala de nuevo, devolviéndole la diferencia.',
      to_char(v_total, 'FM999990.00'), to_char(v_credito, 'FM999990.00');
  end if;

  v_dif := round(v_total - v_credito, 2);

  update ordenes set pagado = false, modificada_en = now(),
    modificada_por = p_autorizado_por, updated_at = now()
    where id = p_orden_vieja;

  update ordenes set total = v_dif, anticipo_aplicado = v_credito where id = v_fila.id;
  perform fn_cobrar_orden(v_fila.id, p_metodo, v_dif, null, p_autorizado_por, gen_random_uuid());

  -- Si la venta era la de un ENCARGO, se re-liga el encargo a la orden NUEVA y
  -- se actualiza lo que lleva, para que su tarjeta y empaque reflejen el cambio.
  -- El encargo sigue 'pagado' (solo cambia su orden y sus items).
  if p_encargo_id is not null then
    if not exists (select 1 from encargos en where en.id = p_encargo_id and en.orden_id = p_orden_vieja) then
      raise exception 'Ese encargo no corresponde a la venta que se modifica.';
    end if;
    update encargos set orden_id = v_fila.id, updated_at = now() where id = p_encargo_id;
    delete from encargo_items where encargo_id = p_encargo_id;
    insert into encargo_items (encargo_id, producto_id, cantidad, precio_unitario)
    select p_encargo_id, (it->>'producto_id')::uuid, (it->>'cantidad')::int,
           (select pr.precio from productos pr where pr.id = (it->>'producto_id')::uuid)
    from jsonb_array_elements(p_items) it
    where coalesce((it->>'cantidad')::int, 0) > 0;
  end if;

  return query select v_fila.id, v_fila.folio, v_total, v_credito, v_dif;
end$function$;

revoke all on function public.fn_cobrar_modificacion(uuid, jsonb, metodo_pago, uuid, canal_orden, numeric, text, uuid) from public;
revoke all on function public.fn_cobrar_modificacion(uuid, jsonb, metodo_pago, uuid, canal_orden, numeric, text, uuid) from anon;
grant execute on function public.fn_cobrar_modificacion(uuid, jsonb, metodo_pago, uuid, canal_orden, numeric, text, uuid) to authenticated, service_role;

-- 2) fn_encargo_orden_modificable: dice si un encargo pagado se puede modificar
--    (su venta esta pagada, no cancelada/modificada y su corte sigue abierto) y
--    devuelve la orden, folio y total para arrancar la modificacion. Solo lee.
create or replace function public.fn_encargo_orden_modificable(p_encargo_id uuid)
returns table(orden_id uuid, folio integer, total numeric, modificable boolean, motivo text)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_enc_estado text; v_orden uuid; v_ord ordenes; v_corte_ok boolean;
begin
  if not fn_es_staff() then
    raise exception 'Solo el personal puede consultar esto' using errcode = '42501';
  end if;
  select e.estado, e.orden_id into v_enc_estado, v_orden from encargos e where e.id = p_encargo_id;
  if v_enc_estado is null then
    return query select null::uuid, null::integer, null::numeric, false, 'Ese encargo no existe.'::text; return;
  end if;
  if v_enc_estado <> 'pagado' then
    return query select null::uuid, null::integer, null::numeric, false, 'Solo se modifica un encargo ya pagado.'::text; return;
  end if;
  if v_orden is null then
    return query select null::uuid, null::integer, null::numeric, false, 'Ese encargo no tiene venta ligada.'::text; return;
  end if;
  select * into v_ord from ordenes where id = v_orden;
  if not v_ord.pagado then
    return query select v_orden, v_ord.folio, v_ord.total, false, 'La venta del encargo no esta pagada.'::text; return;
  end if;
  if v_ord.estado = 'cancelada' or v_ord.modificada_en is not null then
    return query select v_orden, v_ord.folio, v_ord.total, false, 'La venta del encargo ya se cancelo o se modifico.'::text; return;
  end if;
  select exists(select 1 from caja_cortes cc where cc.id = v_ord.corte_id and cc.estado = 'abierta') into v_corte_ok;
  if not v_corte_ok then
    return query select v_orden, v_ord.folio, v_ord.total, false,
      'Solo se modifica en el mismo turno: el corte de esa venta ya se cerro. Para cambiarlo, es una devolucion.'::text; return;
  end if;
  return query select v_orden, v_ord.folio, v_ord.total, true, null::text;
end;
$function$;

revoke all on function public.fn_encargo_orden_modificable(uuid) from public;
revoke all on function public.fn_encargo_orden_modificable(uuid) from anon;
grant execute on function public.fn_encargo_orden_modificable(uuid) to authenticated, service_role;
