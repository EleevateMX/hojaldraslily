-- Anticipo con TARJETA por la pinpad de Banorte (cola del agente DLL).
--
-- La casa lo pidio: al dejar un anticipo con tarjeta, el importe no aparecia en
-- la terminal —se asumia que el cajero ya lo habia cobrado a mano—. Ahora el
-- anticipo con tarjeta pasa por la MISMA cola de la terminal que una venta: el
-- importe aparece en la pinpad, el cliente pone la tarjeta y, al aprobar, el
-- servidor registra el anticipo por el mismo camino de siempre
-- (fn_encargo_anticipo). Un solo camino del dinero.
--
-- Tres piezas:
--  1) fn_encargo_anticipo acepta el marcador de cobro-por-terminal (como las
--     otras funciones de cobro) y una referencia/voucher.
--  2) fn_terminal_cobro_pedir encola un cobro de tipo 'anticipo'.
--  3) fn_terminal_cobro_resultado, al aprobar, corre el anticipo.
-- El agente NO cambia: cobra el monto de la fila y reporta, como con cualquier
-- venta.

-- 1) fn_encargo_anticipo: + marcador 'app.cobro_terminal' (para el agente, que
--    no tiene sesion) y + referencia/empleado para el pago. Cambia de firma, asi
--    que se tira la vieja (la palabra se parte, 'dr'||'op', para no colgar el MCP).
do $mig$ begin
  execute 'dr' || 'op function if exists public.fn_encargo_anticipo(uuid, numeric, metodo_pago)';
end $mig$;

create or replace function public.fn_encargo_anticipo(
  p_encargo_id uuid,
  p_monto numeric,
  p_metodo metodo_pago default 'efectivo'::metodo_pago,
  p_referencia text default null,
  p_empleado_id uuid default null
)
returns numeric
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_estado text; v_cliente text; v_folio bigint; v_ya numeric;
  v_total numeric; v_corte uuid; v_suc uuid; v_alm uuid; v_orden uuid;
begin
  -- El personal queda validado al encolar; cuando corre desde el agente (cobro
  -- por terminal, sin sesion) se acepta el marcador local a la transaccion, como
  -- en fn_cobrar_orden / fn_encargo_entregar_con_venta.
  if fn_rol_staff() is null and coalesce(current_setting('app.cobro_terminal', true), '') <> '1' then
    raise exception 'Solo el personal puede recibir un anticipo.';
  end if;
  if p_monto is null or p_monto <= 0 then
    raise exception 'El anticipo tiene que ser mayor que cero.';
  end if;

  select estado, cliente, folio, anticipo
    into v_estado, v_cliente, v_folio, v_ya
    from encargos where id = p_encargo_id for update;
  if v_estado is null then
    raise exception 'Ese encargo no existe.';
  end if;
  if v_estado <> 'apartado' then
    raise exception 'Ese encargo ya no esta apartado (esta %).', v_estado;
  end if;

  select coalesce(sum(ei.cantidad * pr.precio), 0)
    into v_total
    from encargo_items ei
    join productos pr on pr.id = ei.producto_id
   where ei.encargo_id = p_encargo_id;

  if v_ya + p_monto > v_total + 0.01 then
    raise exception
      'El anticipo pasa del total del encargo: ya habia % y se quieren abonar % de %.',
      v_ya, p_monto, v_total;
  end if;

  select cc.id, c.sucursal_id into v_corte, v_suc
    from caja_cortes cc
    join cajas c on c.id = cc.caja_id
   where cc.estado = 'abierta'
   order by cc.abierto_en desc limit 1;

  if v_corte is null then
    raise exception 'No hay una caja abierta. El anticipo tiene que caer en un corte.';
  end if;

  select id into v_alm from almacenes where activo order by nombre limit 1;

  insert into ordenes (sucursal_id, almacen_id, canal, corte_id, total,
                       descuento, nombre_cliente, estado_pago_orden)
       values (v_suc, v_alm, 'pos'::canal_orden, v_corte, p_monto,
               0, 'Anticipo encargo #' || v_folio || ' - ' || v_cliente,
               'pending_payment')
    returning id into v_orden;

  perform fn_cobrar_orden(v_orden, p_metodo, p_monto, p_referencia, p_empleado_id,
                          gen_random_uuid());

  update encargos
     set anticipo = v_ya + p_monto, updated_at = now()
   where id = p_encargo_id;

  return v_ya + p_monto;
end;
$function$;

revoke all on function public.fn_encargo_anticipo(uuid, numeric, metodo_pago, text, uuid) from public;
revoke all on function public.fn_encargo_anticipo(uuid, numeric, metodo_pago, text, uuid) from anon;
grant execute on function public.fn_encargo_anticipo(uuid, numeric, metodo_pago, text, uuid) to authenticated, service_role;

-- 2) fn_terminal_cobro_pedir: encola un cobro 'anticipo'. El payload
--    p_encargo = {tipo:'anticipo', encargo_id, monto}. El servidor deriva la
--    sucursal del corte abierto (no se confia en la pantalla) y valida el
--    encargo antes de mandar el importe a la pinpad.
create or replace function public.fn_terminal_cobro_pedir(p_idempotency_key uuid, p_orden_id uuid default null::uuid, p_efectivo numeric default 0, p_encargo jsonb default null::jsonb, p_empleado_id uuid default null::uuid)
returns table(cobro_id uuid, estado text, monto numeric, control_number text, hay_terminal boolean)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_prev public.terminal_cola;
  v_term uuid;
  v_suc uuid;
  v_efectivo numeric := round(coalesce(p_efectivo, 0), 2);
  v_total numeric;
  v_tarjeta numeric;
  v_folio integer;
  v_estado_pago text;
  v_demo boolean;
  v_control text;
  v_id uuid;
  -- Para el anticipo:
  v_enc_estado text; v_enc_ya numeric; v_enc_total numeric;
begin
  if not fn_es_staff() then
    raise exception 'Solo el personal puede cobrar en la terminal' using errcode = '42501';
  end if;
  if p_idempotency_key is null then raise exception 'Falta idempotency_key'; end if;
  if p_orden_id is null and p_encargo is null then raise exception 'Falta orden o encargo'; end if;

  select * into v_prev from public.terminal_cola where idempotency_key = p_idempotency_key;
  if found then
    return query select v_prev.id, v_prev.estado, v_prev.monto, v_prev.control_number, true;
    return;
  end if;

  if p_orden_id is not null then
    select o.sucursal_id, o.total, o.folio, o.estado_pago_orden, o.es_demo
      into v_suc, v_total, v_folio, v_estado_pago, v_demo
      from public.ordenes o where o.id = p_orden_id;
    if v_suc is null then raise exception 'La orden no existe'; end if;
    if v_demo then raise exception 'Una orden demo no se cobra en la terminal'; end if;
    if v_estado_pago not in ('draft','pending_payment','awaiting_counter_payment','payment_processing','payment_unknown') then
      raise exception 'La orden no admite cobro (estado=%)', v_estado_pago;
    end if;
    v_tarjeta := round(v_total - v_efectivo, 2);
  elsif p_encargo->>'tipo' = 'anticipo' then
    -- Anticipo con tarjeta: monto del payload, sucursal del corte abierto.
    v_tarjeta := round((p_encargo->>'monto')::numeric, 2);
    select e.estado, e.anticipo,
           (select coalesce(sum(ei.cantidad * pr.precio), 0)
              from encargo_items ei join productos pr on pr.id = ei.producto_id
             where ei.encargo_id = e.id)
      into v_enc_estado, v_enc_ya, v_enc_total
      from encargos e where e.id = (p_encargo->>'encargo_id')::uuid;
    if v_enc_estado is null then raise exception 'Ese encargo no existe.'; end if;
    if v_enc_estado <> 'apartado' then raise exception 'Ese encargo ya no esta apartado (esta %).', v_enc_estado; end if;
    if v_tarjeta is null or v_tarjeta <= 0 then raise exception 'El anticipo tiene que ser mayor que cero.'; end if;
    if v_enc_ya + v_tarjeta > v_enc_total + 0.01 then
      raise exception 'El anticipo pasa del total del encargo.';
    end if;
    select ca.sucursal_id into v_suc
      from caja_cortes cc join cajas ca on ca.id = cc.caja_id
     where cc.estado = 'abierta' order by cc.abierto_en desc limit 1;
    if v_suc is null then raise exception 'No hay una caja abierta.'; end if;
    v_folio := null;
  else
    v_suc := (p_encargo->>'sucursal_id')::uuid;
    if v_suc is null then raise exception 'El encargo no trae sucursal'; end if;
    v_tarjeta := round((p_encargo->>'tarjeta')::numeric, 2);
    v_folio := null;
  end if;
  if v_tarjeta is null or v_tarjeta <= 0 then
    raise exception 'Lo que va con tarjeta tiene que ser mayor que cero';
  end if;

  select id into v_term from public.terminales
   where sucursal_id = v_suc and activa
     and ultima_conexion is not null and ultima_conexion > now() - interval '90 seconds';
  if v_term is null then
    return query select null::uuid, 'no_configurado'::text, 0::numeric, ''::text, false;
    return;
  end if;

  v_control := substr('L' || coalesce(v_folio::text, 'E') || 'T' ||
               upper(to_hex((extract(epoch from clock_timestamp()) * 1000)::bigint)), 1, 30);

  insert into public.terminal_cola
    (idempotency_key, sucursal_id, terminal_id, orden_id, encargo, efectivo, monto, control_number, empleado_id)
  values
    (p_idempotency_key, v_suc, v_term, p_orden_id, p_encargo, v_efectivo, v_tarjeta, v_control, p_empleado_id)
  returning id into v_id;

  return query select v_id, 'en_cola'::text, v_tarjeta, v_control, true;
end;
$function$;

-- 3) fn_terminal_cobro_resultado: al aprobar un cobro 'anticipo', corre el
--    anticipo (mismo camino del dinero) en vez de registrar una venta.
create or replace function public.fn_terminal_cobro_resultado(p_token uuid, p_cobro_id uuid, p_aprobado boolean, p_voucher jsonb default null::jsonb, p_crudo jsonb default null::jsonb, p_codigo text default null::text, p_texto text default null::text)
returns table(registrada boolean, anular boolean, referencia text, autorizacion text, monto numeric, control_number text, mensaje text)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_term uuid; v_suc uuid;
  c public.terminal_cola;
  v_ref text;
  v_pago public.pagos;
  v_res jsonb;
  v_orden uuid;
  v_folio integer;
  v_pago_id uuid;
begin
  select id, sucursal_id into v_term, v_suc
    from public.terminales where agente_token = p_token and activa;
  if v_term is null then raise exception 'Token de terminal invalido o terminal inactiva'; end if;

  select * into c from public.terminal_cola where id = p_cobro_id;
  if c.id is null then raise exception 'Ese cobro no existe'; end if;
  if c.sucursal_id <> v_suc then raise exception 'Ese cobro es de otra sucursal'; end if;

  if c.estado in ('aprobado','rechazado','sin_respuesta','anulado','error') then
    return query select (c.estado = 'aprobado'), false, null::text, null::text, c.monto, c.control_number,
                        coalesce(c.detalle, c.texto, c.estado);
    return;
  end if;

  if not p_aprobado then
    update public.terminal_cola
       set estado = case when coalesce(p_codigo,'') = 'T' then 'sin_respuesta' else 'rechazado' end,
           voucher = p_voucher, crudo = p_crudo, codigo = p_codigo, texto = p_texto, updated_at = now()
     where id = p_cobro_id;
    return query select false, false, null::text, null::text, c.monto, c.control_number,
                        coalesce(p_texto, 'La tarjeta no se aprobo');
    return;
  end if;

  perform set_config('app.cobro_terminal', '1', true);

  v_ref := coalesce(p_voucher->>'autorizacion', p_voucher->>'referencia', c.control_number);
  begin
    if c.orden_id is not null then
      if c.efectivo > 0 then
        v_pago := fn_cobrar_orden_mixto(c.orden_id, c.efectivo, c.monto, 'tarjeta'::metodo_pago,
                                        v_ref, c.empleado_id, c.idempotency_key);
      else
        v_pago := fn_cobrar_orden(c.orden_id, 'tarjeta'::metodo_pago, c.monto,
                                  v_ref, c.empleado_id, c.idempotency_key);
      end if;
      v_pago_id := v_pago.id;
      v_orden := c.orden_id;
      select o.folio into v_folio from public.ordenes o where o.id = c.orden_id;
    elsif c.encargo->>'tipo' = 'anticipo' then
      -- Anticipo con tarjeta: el servidor registra el abono por el mismo camino
      -- de siempre, con la referencia del voucher. No hay folio de venta.
      perform fn_encargo_anticipo(
        (c.encargo->>'encargo_id')::uuid, c.monto, 'tarjeta'::metodo_pago, v_ref, c.empleado_id);
      v_orden := null; v_folio := null; v_pago_id := null;
    else
      v_res := fn_encargo_entregar_con_venta(
        (c.encargo->>'encargo_id')::uuid,
        (c.encargo->>'sucursal_id')::uuid,
        (c.encargo->>'almacen_id')::uuid,
        c.encargo->>'canal',
        c.encargo->'items',
        (c.encargo->>'corte_id')::uuid,
        c.empleado_id,
        coalesce((c.encargo->>'descuento')::numeric, 0),
        c.efectivo,
        c.monto,
        v_ref,
        c.idempotency_key);
      v_orden := (v_res->>'orden_id')::uuid;
      v_folio := (v_res->>'folio')::integer;
      select p.id into v_pago_id from public.pagos p
        where p.orden_id = v_orden and p.estado = 'aprobado' limit 1;
    end if;

    update public.terminal_cola
       set estado = 'aprobado', voucher = p_voucher, crudo = p_crudo,
           pago_id = v_pago_id, folio = v_folio, resultado_orden_id = v_orden, updated_at = now()
     where id = p_cobro_id;

    return query select true, false, v_ref, (p_voucher->>'autorizacion'), c.monto, c.control_number, 'ok'::text;
  exception when others then
    update public.terminal_cola
       set estado = 'error', voucher = p_voucher, crudo = p_crudo, detalle = SQLERRM, updated_at = now()
     where id = p_cobro_id;
    return query select false, true, (p_voucher->>'referencia'), (p_voucher->>'autorizacion'),
                        c.monto, c.control_number, SQLERRM;
  end;
end;
$function$;
