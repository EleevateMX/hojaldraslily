-- Recargar cada pantalla de la tienda por separado desde Admin.
--
-- Lo pidio la casa el 14/12/26 («ese boton de actualizacion de pantallas
-- individuales»). El timbre ya existia (20260824184026), pero su lista era la
-- de la barra de licuados: kiosko, barra, cocina, pantalla. En Hojaldras
-- Produccion, Horno y Empaque escuchaban las tres como «cocina», asi que no se
-- podia recargar una sin las otras, y la Caja no escuchaba.
--
-- Se agregan los nombres de cada pantalla. «cocina» se queda: ahora quiere
-- decir «las tres estaciones» (produccion, horno, empaque), y las pantallas
-- viejas que todavia la escuchen siguen funcionando.

create or replace function public.fn_pantallas_recargar(p_pantalla text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not coalesce(fn_es_jefe(), false) then
    raise exception 'Solo gerencia puede recargar las pantallas';
  end if;
  if p_pantalla not in (
    'caja', 'produccion', 'horno', 'empaque', 'kiosko', 'pantalla',
    'cocina', 'barra', 'todas'
  ) then
    raise exception 'Pantalla desconocida: %', p_pantalla;
  end if;
  insert into senales_pantallas (pantalla, pedido_por)
  values (p_pantalla, fn_empleado_actual());
  -- La tabla es un timbre, no una bitacora: se barre sola.
  delete from senales_pantallas where creado_en < now() - interval '1 day';
end;
$function$;

comment on function public.fn_pantallas_recargar(text) is
  'Timbre de Admin para recargar pantallas de la tienda: caja, produccion, horno, empaque, kiosko, pantalla (la del cliente), cocina (las tres estaciones) o todas.';
