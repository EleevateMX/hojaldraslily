-- Cancelar una factura global y DEVOLVER sus folios.
--
-- La casa lo pidió: poder cancelar una global y que al cancelarla «me devuelva
-- todos mis montos (notas)» para rehacer la global de manera correcta (p. ej.
-- cuando salió con la forma de pago equivocada). El mecanismo es barato porque
-- lo que hace facturable un folio es NO estar amparado: basta marcar la factura
-- `cancelada` y BORRAR su amparo en `facturas_globales_folios` —esos folios
-- vuelven a aparecer en `fn_facturacion_periodo_banco` y se pueden re-timbrar.
--
-- Importante — ESTO NO CANCELA ANTE EL SAT. Un CFDI ya timbrado se cancela en
-- el portal de ContaDigital (la API no expone cancelación aquí). Esta función
-- solo libera los folios en el sistema y marca la fila `cancelada` para rehacer;
-- la pantalla lo dice claro. Re-timbrar sin cancelar primero en ContaDigital
-- dejaría DOS CFDI válidos del mismo ingreso.
--
-- Idempotente: cancelar una ya cancelada no truena (borra lo que quede y
-- reporta 0). Solo gerencia o contabilidad.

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
  if not fn_puede_facturar() then
    raise exception 'Solo gerencia o contabilidad pueden cancelar facturas' using errcode = '42501';
  end if;

  select estatus into v_estatus from facturas_globales where id = p_id;
  if not found then
    raise exception 'Esa factura no existe' using errcode = 'P0002';
  end if;

  -- Libera los folios que amparaba (vuelven a ser facturables).
  delete from facturas_globales_folios where factura_id = p_id;
  get diagnostics v_n = row_count;

  -- Marca la fila cancelada (si ya lo estaba, no pasa nada).
  if v_estatus is distinct from 'cancelada' then
    update facturas_globales
      set estatus = 'cancelada', updated_at = now()
      where id = p_id;
  end if;

  return query select v_n;
end;
$function$;

revoke all on function public.fn_cancelar_factura_global(uuid) from public, anon;
grant execute on function public.fn_cancelar_factura_global(uuid) to authenticated;
