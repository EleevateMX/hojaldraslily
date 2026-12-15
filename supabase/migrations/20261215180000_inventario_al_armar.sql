-- Horno #10: el inventario sube cuando PRODUCCIÓN marca, no cuando el Horno saca
--
-- La casa rediseñó el camino del pan (videos 15/12): el Horno ya no marca «ya
-- salió», queda solo de vista (qué hay y en cuánto sale) y se actualiza solo
-- cuando Producción marca. Y el inventario sube **al marcar en Producción** —lo
-- que la mesa arma cuenta como pan—, no en un paso aparte del Horno.
--
-- Esto REVIERTE a propósito el invariante viejo «el inventario sube en H, no en
-- P». Antes un molde armado era masa y el pan entraba al inventario al SALIR del
-- horno (cantidad_hecha, vía el trigger fn_produccion_desde_orden). Ahora
-- `fn_produccion_armar` mueve `cantidad_hecha` junto con `moldes_armados`, así
-- que el mismo trigger —sin tocarlo— mete el pan al inventario en cuanto la mesa
-- lo marca, molde por molde. `moldes_en_horno` se deja en 0: ya no hay un paso
-- de horno que lo sostenga, y así el check `opi_etapas_coherentes` se cumple
-- (cantidad_hecha = moldes_armados, moldes_en_horno = 0).
--
-- Se quita además el candado «ya hay N en el horno o fuera: no se puede bajar a
-- X»: en el modelo nuevo bajar un molde es corregir (un ajuste de inventario,
-- que el trigger apunta como delta negativo), no algo imposible. El único piso
-- es 0, que ya lo da `p_moldes >= 0`.
--
-- OJO (regla del repo): esto es camino de inventario y se prueba EN LA TIENDA,
-- no desde aquí. Hacer una venta tras marcar en Producción y revisar que el
-- inventario de cuadros cuadra, y que «quitar 1» lo regresa.

create or replace function public.fn_produccion_armar(p_item_id uuid, p_moldes integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_quien text; v_orden uuid; v_fila orden_produccion_items%rowtype;
begin
  if fn_rol_staff() is null then
    raise exception 'Solo el personal puede marcar producción.';
  end if;

  select e.nombre into v_quien
    from empleados e where e.auth_user_id = auth.uid() and e.activo limit 1;

  select * into v_fila from orden_produccion_items where id = p_item_id for update;
  if v_fila.id is null then
    raise exception 'Ese renglón de producción no existe.';
  end if;

  if p_moldes is null or p_moldes < 0 then
    raise exception 'Los moldes no pueden ser negativos.';
  end if;
  if p_moldes > coalesce(v_fila.moldes, 0) then
    raise exception 'Se pidieron % moldes y estás marcando %.', v_fila.moldes, p_moldes;
  end if;

  -- El inventario sube AQUÍ: cantidad_hecha sigue a moldes_armados, así que el
  -- trigger de inventario mete (o ajusta) el pan al momento. moldes_en_horno en
  -- 0 porque ya no hay paso de horno.
  update orden_produccion_items
     set moldes_armados  = p_moldes,
         cantidad_hecha  = p_moldes,
         moldes_en_horno = 0,
         terminado_por   = coalesce(v_quien, terminado_por)
   where id = p_item_id
   returning orden_id into v_orden;

  perform fn_produccion_refrescar_estado(v_orden);

  return jsonb_build_object('armados', p_moldes, 'pedidos', v_fila.moldes);
end $function$;
