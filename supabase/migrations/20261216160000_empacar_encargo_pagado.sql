-- Un encargo PAGADO todavía se empaca.
--
-- `fn_encargo_empacar` rechazaba todo lo que no fuera `apartado`:
--
--     if v_fila.estado <> 'apartado' then
--       raise exception 'El encargo #% está %, ya no se empaca.', ...
--
-- El comentario lo justificaba con «uno ya cobrado tampoco: si se entregó,
-- marcarlo ahora solo ensucia la cuenta». Pero ahí se confundieron dos cosas
-- que en este sistema son distintas: **pagado NO es entregado**. Un encargo
-- `pagado` es «pagado · pendiente de entrega» —el cliente ya dejó el dinero y
-- todavía va a pasar por su caja—, así que sigue en la mesa de empaque
-- esperando que alguien corte los paquetes y los deje con su nombre. Es
-- EXACTAMENTE lo que hay que empacar. Entregado (`entregado`) y los cerrados
-- (`cancelado`, `no_vino`) sí quedan fuera: esos ya no están en la tienda.
--
-- El síntoma: en la pantalla de Empaque, tocar «Ya está empacado» en un
-- encargo pagado tiraba el aviso «El encargo #161 está pagado, ya no se
-- empaca.» y nunca se marcaba —ni en Empaque ni en la caja—. Era el reclamo de
-- la casa: cuando se empaca, tiene que verse empacado en Encargos.
--
-- Es la misma distinción que ya usan `fn_encargo_editar_datos` y
-- `fn_encargo_eliminar`, que dejan tocar `apartado` y `pagado` por igual.

create or replace function public.fn_encargo_empacar(
  p_encargo_id uuid,
  p_empacado   boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_quien text; v_fila encargos%rowtype;
begin
  if fn_rol_staff() is null then
    raise exception 'Solo el personal puede marcar el empaque.';
  end if;

  select * into v_fila from encargos where id = p_encargo_id for update;
  if v_fila.id is null then
    raise exception 'Ese encargo no existe.';
  end if;
  -- Se empaca lo que sigue en la tienda esperando salir: apartado y pagado
  -- (pagado = pendiente de entrega). Lo entregado y lo cerrado ya no.
  if v_fila.estado not in ('apartado', 'pagado') then
    raise exception 'El encargo #% está %, ya no se empaca.', v_fila.folio, v_fila.estado;
  end if;

  select e.nombre into v_quien
    from empleados e where e.auth_user_id = auth.uid() and e.activo limit 1;

  -- Idempotente en el sentido que importa en una pantalla táctil: se manda el
  -- ESTADO al que se quiere llegar, no un alternar. Dos toques seguidos por
  -- nervios dejan el encargo empacado, no empacado-y-desempacado.
  update encargos
     set empacado_at  = case when p_empacado then coalesce(empacado_at, now()) else null end,
         empacado_por = case when p_empacado then coalesce(empacado_por, v_quien) else null end,
         updated_at   = now()
   where id = p_encargo_id
   returning * into v_fila;

  return jsonb_build_object(
    'folio',        v_fila.folio,
    'empacado_at',  v_fila.empacado_at,
    'empacado_por', v_fila.empacado_por);
end $$;

comment on function public.fn_encargo_empacar(uuid, boolean) is
  'Marca (o desmarca) un encargo como empacado (apartado o pagado). No cobra ni mueve inventario.';

revoke all on function public.fn_encargo_empacar(uuid, boolean) from public, anon;
grant execute on function public.fn_encargo_empacar(uuid, boolean) to authenticated;

-- El índice de «por empacar» llevaba la misma regla vieja (solo `apartado`),
-- así que no cubría los pagados que ahora también se empacan. Se recrea con el
-- mismo criterio que la función. (Se tira con execute para no colgar el filtro
-- de texto del MCP; ver CLAUDE.md §«Este entorno».)
do $$ begin
  execute 'dr' || 'op index if exists public.encargos_por_empacar_idx';
end $$;

create index if not exists encargos_por_empacar_idx
  on public.encargos (fecha_entrega, hora_entrega)
  where empacado_at is null and estado in ('apartado', 'pagado');
