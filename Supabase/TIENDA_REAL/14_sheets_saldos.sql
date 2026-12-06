-- =====================================================================
-- TIENDA REAL · Archivo 14 · Saldos en la hoja de Google
--
-- Para las pestañas "Saldo revendedores" y "Saldo clientes" de la hoja.
-- Solo lee datos (no cambia nada). Necesita el archivo 12 (saldo).
-- Se puede repetir.
-- =====================================================================
begin;

create or replace function public.sheet_saldos(p_secret text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.ss_sheet_check(p_secret);
  return coalesce((
    select jsonb_agg(x order by x.tipo desc, x.saldo desc, lower(x.nombre)) from (
      select
        case when p.role = 'reseller' then 'Revendedor' else 'Cliente' end as tipo,
        coalesce(nullif(trim(p.full_name), ''), 'Sin nombre') as nombre,
        coalesce(u.email, '') as correo_registro,
        case when p.role = 'reseller' then coalesce(p.whatsapp, '') else '' end as whatsapp,
        coalesce(w.balance, 0) as saldo,
        coalesce(t.en_revision, 0) as en_revision,
        coalesce(m.recargado, 0) as total_recargado,
        coalesce(m.gastado, 0) as total_gastado,
        t.ultima_recarga::text as ultima_recarga,
        (m.ultimo at time zone 'America/Guatemala')::date::text as ultimo_movimiento
      from public.profiles p
      left join auth.users u on u.id = p.id
      left join public.wallets w on w.user_id = p.id
      left join lateral (
        select sum(tp.amount) filter (where tp.status = 'pending') as en_revision,
               max((tp.reviewed_at at time zone 'America/Guatemala')::date) filter (where tp.status = 'approved') as ultima_recarga
        from public.wallet_topups tp where tp.user_id = p.id
      ) t on true
      left join lateral (
        select sum(mv.amount) filter (where mv.kind in ('topup', 'adjust') and mv.amount > 0) as recargado,
               -sum(mv.amount) filter (where mv.kind in ('purchase', 'renewal', 'refund')) as gastado,
               max(mv.created_at) as ultimo
        from public.wallet_movements mv where mv.user_id = p.id
      ) m on true
      where coalesce(p.role, '') <> 'admin'
    ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.sheet_saldos(text) from public;
grant execute on function public.sheet_saldos(text) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
