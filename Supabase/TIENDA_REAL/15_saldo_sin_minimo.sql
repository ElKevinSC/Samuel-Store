-- =====================================================================
-- TIENDA REAL · Archivo 15 · Saldo sin mínimo + correos en el panel
--
-- · Sin mínimo para recargar saldo (Q7, Q14...).
-- · Para buscar por correo en 💰 Saldo: solo el administrador puede leer
--   el correo con el que se registró cada usuario.
-- No toca saldos, recargas ni pedidos. Se puede repetir.
-- =====================================================================
begin;

create or replace function public.request_wallet_topup(
  p_amount numeric, p_reference_nc text, p_deposit_date date, p_receipt_path text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_id uuid;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.'; end if;
  select p.role into v_role from public.profiles p where p.id = v_uid;
  if v_role is null then raise exception 'Completa tu registro para usar saldo.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Escribe cuánto vas a recargar.'; end if;
  if p_amount > 20000 then raise exception 'Para recargas mayores a Q20,000 escríbenos por WhatsApp.'; end if;
  if p_amount <> round(p_amount, 2) then raise exception 'Escribe el monto con máximo 2 decimales.'; end if;
  if coalesce(trim(p_reference_nc), '') = '' or p_deposit_date is null or coalesce(p_receipt_path, '') = '' then
    raise exception 'Completa todos los campos y adjunta el comprobante.';
  end if;
  if p_deposit_date > (now() at time zone 'America/Guatemala')::date + 1 then
    raise exception 'La fecha del depósito no puede ser futura.';
  end if;
  if split_part(p_receipt_path, '/', 1) <> v_uid::text then raise exception 'Comprobante inválido.'; end if;
  if (select count(*) from public.wallet_topups t where t.user_id = v_uid and t.status = 'pending') >= 3 then
    raise exception 'Ya tienes 3 recargas en revisión. Espera a que las aprobemos.';
  end if;
  if exists (
    select 1 from public.wallet_topups t
    where lower(trim(t.reference_nc)) = lower(trim(p_reference_nc)) and t.status in ('pending', 'approved')
  ) then
    raise exception 'Esa referencia ya se usó en otra recarga.';
  end if;

  insert into public.wallet_topups (user_id, amount, reference_nc, deposit_date, receipt_path)
  values (v_uid, p_amount, left(trim(p_reference_nc), 60), p_deposit_date, p_receipt_path)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.request_wallet_topup(numeric, text, date, text) from public, anon;
grant execute on function public.request_wallet_topup(numeric, text, date, text) to authenticated;

-- Correo de registro de cada usuario, SOLO para el administrador.
create or replace function public.admin_user_emails()
returns table (id uuid, email text) language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede ver los correos.'; end if;
  return query select u.id, u.email::text from auth.users u;
end;
$$;
revoke all on function public.admin_user_emails() from public, anon;
grant execute on function public.admin_user_emails() to authenticated;

commit;

notify pgrst, 'reload schema';
