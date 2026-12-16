-- `fn_cancelar_factura_global` ahora también la puede llamar el SERVIDOR
-- (service_role), para que la Edge Function `contadigital-cancelar` libere los
-- folios DESPUÉS de que ContaDigital confirme la cancelación del CFDI. Mismo
-- cuerpo; solo se afloja el candado para service_role, igual que las demás
-- funciones de facturación. Desde la pantalla (gerencia/contabilidad) sigue
-- exigiéndose `fn_puede_facturar()`.

create or replace function public.fn_cancelar_factura_global(p_id uuid)
 returns table(folios_liberados integer)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_estatus text;
  v_n integer;
begin
  if not fn_puede_facturar() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Solo gerencia o contabilidad pueden cancelar facturas' using errcode = '42501';
  end if;

  select estatus into v_estatus from facturas_globales where id = p_id;
  if not found then
    raise exception 'Esa factura no existe' using errcode = 'P0002';
  end if;

  delete from facturas_globales_folios where factura_id = p_id;
  get diagnostics v_n = row_count;

  if v_estatus is distinct from 'cancelada' then
    update facturas_globales
      set estatus = 'cancelada', updated_at = now()
      where id = p_id;
  end if;

  return query select v_n;
end;
$function$;
