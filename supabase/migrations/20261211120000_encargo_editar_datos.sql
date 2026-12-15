-- Editar los DATOS de un encargo (nombre, telefono, fecha, hora, nota) aunque
-- ya este PAGADO, sin tocar lo que lleva ni el dinero.
--
-- La casa lo pidio: un encargo ya pagado no dejaba cambiar nada, asi que para
-- mover la hora de entrega ponian notas de parche ("CAMBIO HORARIO … CANCELAR
-- ESTE CUANDO VENGA Y DARLE ENTREGAR AL OTRO"). Cambiar el nombre o la hora de
-- entrega de un encargo NO toca inventario ni corte —la venta ya se registro
-- en su dia; `hora_entrega`/`fecha_entrega` son solo cuando pasan a recogerlo—,
-- asi que es seguro permitirlo en un pagado.
--
-- Lo que SI toca dinero/inventario (cambiar lo que lleva, el precio, el estado
-- de pago) NO se hace aqui: eso es modificar la venta (Historial de la caja).
-- Por eso esta funcion no toca `encargo_items`, `total`, `anticipo` ni la orden.
--
-- `fn_encargo_editar` (el de siempre, que SI reescribe items) se queda solo
-- para 'apartado'. Este es el camino de datos, para apartado o pagado.
create or replace function public.fn_encargo_editar_datos(
  p_encargo_id uuid,
  p_cliente text,
  p_telefono text default null,
  p_fecha_entrega date default null,
  p_hora_entrega text default null,
  p_nota text default null
)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare v_estado text;
begin
  if fn_rol_staff() is null then
    raise exception 'Solo el personal puede editar encargos.';
  end if;
  if length(trim(coalesce(p_cliente, ''))) < 2 then
    raise exception 'Falta el nombre de quien encarga.';
  end if;

  select estado into v_estado from encargos where id = p_encargo_id for update;
  if v_estado is null then
    raise exception 'Ese encargo no existe.';
  end if;
  -- Un encargo ya cerrado (entregado, cancelado, no vino) no se toca: ya es
  -- historia. Solo lo vivo —apartado o pagado pendiente de entrega—.
  if v_estado not in ('apartado', 'pagado') then
    raise exception 'Ese encargo ya se cerro (esta %); no se puede editar.', v_estado;
  end if;

  update encargos
     set cliente = trim(p_cliente),
         telefono = nullif(trim(coalesce(p_telefono, '')), ''),
         fecha_entrega = p_fecha_entrega,
         hora_entrega = nullif(trim(coalesce(p_hora_entrega, '')), ''),
         nota = nullif(trim(coalesce(p_nota, '')), ''),
         updated_at = now()
   where id = p_encargo_id;
end;
$function$;

revoke all on function public.fn_encargo_editar_datos(uuid, text, text, date, text, text) from public;
revoke all on function public.fn_encargo_editar_datos(uuid, text, text, date, text, text) from anon;
grant execute on function public.fn_encargo_editar_datos(uuid, text, text, date, text, text) to authenticated, service_role;
