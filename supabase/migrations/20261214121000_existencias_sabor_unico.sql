-- fn_existencias_por_sabor: UNA fila por sabor, aunque viva en varias categorias
-- (mismo bug y mismo arreglo que fn_existencias_por_molde en la migracion de
-- junto). El `sabores` era `distinct p.sabor, c.nombre`, asi que el Coctel —que
-- quedo en «Menu del dia» y en «Por encargo»— daba DOS filas, y eso duplicaba en
-- sus llamadores (fn_horno_sacar, fn_horneada_registrar, fn_produccion_avanzar,
-- fn_paquetes_del_dia). Se agrupa por sabor; la categoria es una etiqueta.
create or replace function public.fn_existencias_por_sabor(p_fecha date default null::date)
returns table(sabor text, imagen_url text, categoria text, cuadros_horneados bigint, cuadros_mermados bigint, cuadros_vendidos bigint, cuadros_apartados bigint, cuadros_libres bigint, cuadros_por_molde integer, moldes_horneados numeric)
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  with dia as (
    select coalesce(p_fecha, (now() at time zone 'America/Merida')::date) as d
  ),
  par as (select coalesce(min(cuadros_por_molde), 48) as cpm from parametros),
  sabores as (
    select p.sabor, min(c.nombre) as categoria
    from productos p join categorias c on c.id = p.categoria_id
    where p.activo and not p.es_extra and c.activa and p.cuadros is not null
    group by p.sabor
  ),
  foto as (
    select p.sabor, min(p.imagen_url) as imagen_url
    from productos p where p.sabor is not null group by p.sabor
  ),
  hecho as (
    select pr.sabor,
           sum(pr.cantidad) filter (where pr.motivo = 'horneado')   as horneados,
           -sum(pr.cantidad) filter (where pr.motivo <> 'horneado') as mermados,
           sum(pr.cantidad)                                         as neto
    from produccion pr cross join dia
    where pr.fecha = dia.d and pr.sabor is not null
    group by pr.sabor
  ),
  vendido as (
    select p.sabor, sum(oi.cantidad * coalesce(p.cuadros, 0)) as cuadros
    from orden_items oi
    join productos p on p.id = oi.producto_id
    join ordenes o on o.id = oi.orden_id
    cross join dia
    where o.pagado and coalesce(o.es_demo, false) = false
      and (o.created_at at time zone 'America/Merida')::date = dia.d
      and p.sabor is not null
    group by p.sabor
  ),
  apartado as (
    select p.sabor, sum(ei.cantidad * coalesce(p.cuadros, 0)) as cuadros
    from encargo_items ei
    join productos p on p.id = ei.producto_id
    join encargos e on e.id = ei.encargo_id
    cross join dia
    where e.estado = 'apartado' and p.sabor is not null
      and (e.fecha_entrega is null or e.fecha_entrega <= dia.d)
    group by p.sabor
  )
  select
    s.sabor,
    foto.imagen_url,
    s.categoria,
    coalesce(hecho.horneados, 0)::bigint,
    coalesce(hecho.mermados, 0)::bigint,
    coalesce(vendido.cuadros, 0)::bigint,
    coalesce(apartado.cuadros, 0)::bigint,
    (coalesce(hecho.neto, 0) - coalesce(vendido.cuadros, 0)
       - coalesce(apartado.cuadros, 0))::bigint,
    par.cpm,
    round(coalesce(hecho.horneados, 0)::numeric / par.cpm, 1)
  from sabores s
  cross join par
  left join foto     on foto.sabor = s.sabor
  left join hecho    on hecho.sabor = s.sabor
  left join vendido  on vendido.sabor = s.sabor
  left join apartado on apartado.sabor = s.sabor
  order by s.categoria, s.sabor;
$function$;
