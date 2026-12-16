-- Bitácora de diagnóstico de ContaDigital, para dejar rastro de lo que la Edge
-- Function `contadigital-producto` leyó/cambió en el producto genérico de pan
-- (poner Tasa 0% en vez de Exento). Se escribe desde la Edge Function con
-- service_role; se lee desde Admin (gerencia/contabilidad) y para verificar el
-- cambio contra ContaDigital sin tener que entrar al portal.
--
-- No es dato de negocio: es evidencia de una operación fiscal puntual.

create table if not exists public.contadigital_diagnostico (
  id         uuid primary key default gen_random_uuid(),
  creado_at  timestamptz not null default now(),
  accion     text not null,
  datos      jsonb not null default '{}'::jsonb
);

alter table public.contadigital_diagnostico enable row level security;

-- Sin política para anon/authenticated: solo la Edge Function (service_role,
-- que se salta RLS) escribe, y la lectura va por función definer / Admin.
revoke all on table public.contadigital_diagnostico from anon, authenticated;

-- Lo último que vio/cambió la Edge Function (para Admin y para verificar).
create or replace function public.fn_contadigital_diagnostico_ultimo()
 returns setof public.contadigital_diagnostico
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select *
  from contadigital_diagnostico
  where fn_puede_facturar()
  order by creado_at desc
  limit 10
$function$;

revoke all on function public.fn_contadigital_diagnostico_ultimo() from public, anon;
grant execute on function public.fn_contadigital_diagnostico_ultimo() to authenticated;
