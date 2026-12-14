-- La masa es UNA para todos los panes.
--
-- La casa lo corrigio el mismo 14/12/26: la masa de hojaldra es la misma para
-- todos los sabores (el sabor es el relleno), asi que la mesa no cuenta masas
-- por sabor sino una sola cuenta. Se guarda en masas_mesa con sabor = 'Masa';
-- cada «+ Hice 1 molde», del pan que sea, gasta una de esa cuenta, y «Me
-- equivoqué, quitar 1» la regresa. fn_mesa_masas no cambia: la pantalla le
-- manda 'Masa'. Cuando esto se aplico no habia ninguna masa apuntada.

comment on table public.masas_mesa is
  'Masas que tiene la mesa de produccion. La cuenta de verdad es la fila sabor = ''Masa'' (una para todos los panes); cada «+ Hice 1 molde» gasta una. Se queda de un dia para otro.';
create or replace function public.fn_mesa_hice_molde(p_sabor text, p_molde integer default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_quien text;
  v_sabor text := nullif(trim(coalesce(p_sabor, '')), '');
  v_hoy date := (now() at time zone 'America/Merida')::date;
  v_item orden_produccion_items%rowtype;
  v_orden uuid;
  v_molde integer;
  v_masas integer;
begin
  if fn_rol_staff() is null then
    raise exception 'Solo el personal puede marcar producción.';
  end if;
  if v_sabor is null then
    raise exception 'Falta el sabor.';
  end if;
  if p_molde is not null and p_molde not in (24, 48) then
    raise exception 'El molde tiene que ser de 24 o de 48, no de %.', p_molde;
  end if;

  select e.nombre into v_quien
    from empleados e where e.auth_user_id = auth.uid() and e.activo limit 1;

  -- a) Lo que gerencia ya pidio y todavia falta: primero lo mas viejo.
  select i.* into v_item
    from orden_produccion_items i
    join ordenes_produccion o on o.id = i.orden_id
   where lower(trim(i.sabor)) = lower(v_sabor)
     and i.unidad = 'molde'
     and o.estado in ('pendiente', 'en_proceso', 'en_horno')
     and o.fecha <= v_hoy
     and coalesce(i.moldes, 0) > i.moldes_armados
     and (p_molde is null or i.cuadros_por_molde = p_molde)
   order by o.fecha, o.hora_objetivo nulls last, o.created_at
   limit 1
   for update of i;

  -- b) Nada pedido: va a la orden del dia «Lo hizo la mesa».
  if v_item.id is null then
    select coalesce(p_molde, min(cuadros_por_molde), 48) into v_molde from parametros;
    if v_molde not in (24, 48) then v_molde := 48; end if;

    select o.id into v_orden
      from ordenes_produccion o
     where o.fecha = v_hoy and o.nota = 'Lo hizo la mesa' and o.estado <> 'cancelada'
     order by o.created_at
     limit 1
     for update;

    if v_orden is null then
      insert into ordenes_produccion (nota, creada_por, fecha)
      values ('Lo hizo la mesa', v_quien, v_hoy)
      returning id into v_orden;
    end if;

    select i.* into v_item
      from orden_produccion_items i
     where i.orden_id = v_orden
       and lower(trim(i.sabor)) = lower(v_sabor)
       and i.unidad = 'molde'
       and i.cuadros_por_molde = v_molde
     limit 1
     for update;

    if v_item.id is null then
      insert into orden_produccion_items
        (orden_id, sabor, moldes, cantidad_hecha, cuadros_por_molde, unidad)
      values (v_orden, v_sabor, 1, 0, v_molde, 'molde')
      returning * into v_item;
    else
      update orden_produccion_items set moldes = coalesce(moldes, 0) + 1
       where id = v_item.id
      returning * into v_item;
    end if;
  end if;

  -- El mismo camino de siempre: armado, y de ahi al Horno.
  perform fn_produccion_armar(v_item.id, v_item.moldes_armados + 1);

  -- Un molde, del pan que sea, gasta una masa de la cuenta UNICA ('Masa').
  -- Sin cuenta apuntada no se inventa una.
  update masas_mesa
     set masas = greatest(masas - 1, 0), actualizado_at = now(), actualizado_por = v_quien
   where sabor = 'Masa'
  returning masas into v_masas;

  return jsonb_build_object(
    'item_id', v_item.id,
    'armados', v_item.moldes_armados + 1,
    'moldes', v_item.moldes,
    'masas', v_masas
  );
end;
$function$;

comment on function public.fn_mesa_hice_molde(text, integer) is
  '«+ Hice 1 molde»: abona a lo que gerencia pidio de ese sabor, o lo apunta en la orden del dia «Lo hizo la mesa». Gasta una masa.';

-- ---------------------------------------------------------------------------
-- 4. «Me equivoqué, quitar 1»
-- ---------------------------------------------------------------------------
create or replace function public.fn_mesa_quitar_molde(p_sabor text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_quien text;
  v_sabor text := nullif(trim(coalesce(p_sabor, '')), '');
  v_hoy date := (now() at time zone 'America/Merida')::date;
  v_id uuid; v_orden uuid; v_moldes integer; v_armados integer; v_hecha integer;
  v_nota text;
  v_masas integer;
begin
  if fn_rol_staff() is null then
    raise exception 'Solo el personal puede marcar producción.';
  end if;

  select e.nombre into v_quien
    from empleados e where e.auth_user_id = auth.uid() and e.activo limit 1;

  -- El ultimo molde armado de hoy que todavia no entra al horno.
  select i.id, i.orden_id, coalesce(i.moldes, 0), i.moldes_armados, i.cantidad_hecha, o.nota
    into v_id, v_orden, v_moldes, v_armados, v_hecha, v_nota
    from orden_produccion_items i
    join ordenes_produccion o on o.id = i.orden_id
   where lower(trim(i.sabor)) = lower(v_sabor)
     and i.unidad = 'molde'
     and o.estado <> 'cancelada'
     and o.fecha <= v_hoy
     and i.moldes_armados > i.cantidad_hecha + i.moldes_en_horno
   order by (o.nota = 'Lo hizo la mesa') desc, o.created_at desc
   limit 1
   for update of i;

  if v_id is null then
    raise exception 'No hay un molde de % armado que se pueda quitar (los del horno ya no se quitan).', v_sabor;
  end if;

  perform fn_produccion_armar(v_id, v_armados - 1);

  -- En la orden de la mesa el pedido ES lo hecho: se quita tambien.
  if v_nota = 'Lo hizo la mesa' then
    if v_moldes <= 1 and v_armados - 1 = 0 and v_hecha = 0 then
      delete from orden_produccion_items where id = v_id;
    else
      update orden_produccion_items set moldes = moldes - 1 where id = v_id;
    end if;
    perform fn_produccion_refrescar_estado(v_orden);
  end if;
  -- La masa regresa.
  update masas_mesa
     set masas = masas + 1, actualizado_at = now(), actualizado_por = v_quien
   where sabor = 'Masa'
  returning masas into v_masas;

  return jsonb_build_object('item_id', v_id, 'armados', v_armados - 1, 'masas', v_masas);
end;
$function$;

comment on function public.fn_mesa_quitar_molde(text) is
  '«Me equivoqué, quitar 1»: deshace el ultimo molde armado de hoy de ese sabor que no ha entrado al horno, y regresa la masa.';
