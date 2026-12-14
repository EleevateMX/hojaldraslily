-- fn_existencias_por_molde: UNA fila por sabor, aunque el sabor viva en varias
-- categorias.
--
-- El bug: el CTE `sabores` era `select distinct p.sabor, c.nombre` (sabor Y
-- categoria). Un sabor que vive en DOS categorias —el Coctel, que quedo en
-- «Menu del dia» y en «Por encargo»— daba DOS filas, y el join final
-- `sabores s join p3 on p3.sabor = s.sabor` (solo por sabor) las multiplicaba:
-- 2 x 2 = 4 filas del mismo sabor. Coctel era el unico sabor en dos categorias,
-- por eso solo el se rompia. Y fn_catalogo_del_dia, que hace
-- `left join ex on ex.sabor = p.sabor`, multiplicaba cada producto Coctel por
-- esas 4 filas: en «Apartar un encargo» aparecia el Coctel repetido 4 veces y,
-- como todas las copias comparten el mismo producto_id, tocar «+» en una las
-- encendia todas y el total las sumaba (1 pieza marcada, $460 = 4 x 115).
--
-- El pan de un sabor es el mismo sin importar en que categoria se venda, asi
-- que la existencia por molde es UNA por sabor. Se agrupa por sabor y la
-- categoria pasa a ser una etiqueta (min, deterministica). Asi p1..p3 y el join
-- final quedan a una fila por sabor, y el catalogo deja de duplicar.
create or replace function public.fn_existencias_por_molde(p_fecha date default null::date)
returns table(sabor text, imagen_url text, categoria text, cuadros_horneados bigint, cuadros_mermados bigint, cuadros_vendidos bigint, cuadros_apartados bigint, cuadros_libres bigint, horneados_48 bigint, horneados_24 bigint, libres_48 bigint, libres_24 bigint)
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  with dia as (select coalesce(p_fecha, (now() at time zone 'America/Merida')::date) as d),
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
      coalesce(sum(pr.cantidad) filter (where pr.motivo = 'horneado'), 0) as horneados,
      coalesce(-sum(pr.cantidad) filter (where pr.motivo <> 'horneado'), 0) as mermados,
      coalesce(sum(pr.cantidad) filter (where coalesce(pr.cuadros_por_molde,48) = 48), 0) as neto_48,
      coalesce(sum(pr.cantidad) filter (where pr.cuadros_por_molde = 24), 0) as neto_24,
      coalesce(sum(pr.cantidad) filter (where pr.motivo = 'horneado'
                 and coalesce(pr.cuadros_por_molde,48) = 48), 0) as h48,
      coalesce(sum(pr.cantidad) filter (where pr.motivo = 'horneado'
                 and pr.cuadros_por_molde = 24), 0) as h24
    from produccion pr cross join dia
    where pr.fecha = dia.d and pr.sabor is not null
    group by pr.sabor
  ),
  salidas as (
    select p.sabor, coalesce(p.cuadros,0) as paq,
           oi.cantidad * coalesce(p.cuadros,0) as cuadros, true as es_venta
    from orden_items oi
    join productos p on p.id = oi.producto_id
    join ordenes o on o.id = oi.orden_id
    cross join dia
    where o.pagado and coalesce(o.es_demo,false) = false
      and (o.created_at at time zone 'America/Merida')::date = dia.d
      and p.sabor is not null
    union all
    select p.sabor, coalesce(p.cuadros,0), ei.cantidad * coalesce(p.cuadros,0), false
    from encargo_items ei
    join productos p on p.id = ei.producto_id
    join encargos e on e.id = ei.encargo_id
    cross join dia
    where e.estado = 'apartado' and p.sabor is not null
      and (e.fecha_entrega is null or e.fecha_entrega <= dia.d)
  ),
  consumo as (
    select s.sabor,
      coalesce(sum(s.cuadros) filter (where s.es_venta), 0) as vendidos,
      coalesce(sum(s.cuadros) filter (where not s.es_venta), 0) as apartados,
      coalesce(sum(s.cuadros) filter (where s.paq >= 48), 0) as d48,
      coalesce(sum(s.cuadros) filter (where s.paq = 24), 0) as d24,
      coalesce(sum(s.cuadros) filter (where s.paq > 0 and s.paq < 24), 0) as dch
    from salidas s group by s.sabor
  ),
  p1 as (
    select s.sabor,
           coalesce(h.neto_48,0) - coalesce(c.d48,0) as p48,
           coalesce(h.neto_24,0) as p24,
           coalesce(c.dch,0) as dch, coalesce(c.d24,0) as d24
    from sabores s
    left join hecho h on h.sabor = s.sabor
    left join consumo c on c.sabor = s.sabor
  ),
  p2 as (
    select sabor,
           p48 - least(greatest(p48,0), dch) as p48,
           p24 - (dch - least(greatest(p48,0), dch)) as p24,
           d24
    from p1
  ),
  p3 as (
    select sabor,
           p48 - (d24 - least(greatest(p24,0), d24)) as libres_48,
           p24 - least(greatest(p24,0), d24) as libres_24
    from p2
  )
  select
    s.sabor, foto.imagen_url, s.categoria,
    coalesce(hecho.horneados,0)::bigint,
    coalesce(hecho.mermados,0)::bigint,
    coalesce(consumo.vendidos,0)::bigint,
    coalesce(consumo.apartados,0)::bigint,
    (p3.libres_48 + p3.libres_24)::bigint,
    coalesce(hecho.h48,0)::bigint,
    coalesce(hecho.h24,0)::bigint,
    p3.libres_48::bigint,
    p3.libres_24::bigint
  from sabores s
  join p3 on p3.sabor = s.sabor
  left join foto    on foto.sabor = s.sabor
  left join hecho   on hecho.sabor = s.sabor
  left join consumo on consumo.sabor = s.sabor
  order by s.categoria, s.sabor;
$function$;
