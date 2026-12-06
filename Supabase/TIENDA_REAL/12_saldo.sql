-- =====================================================================
-- TIENDA REAL · Archivo 12 · Saldo para clientes y revendedores
--
-- · Cualquier usuario registrado (cliente o revendedor) deposita
--   (cualquier cantidad) y sube su comprobante. Cada quien paga con su precio:
--   el cliente con precio de cliente y el revendedor con el suyo.
-- · El administrador aprueba la recarga una vez y se le suma el saldo.
-- · Con saldo compra al instante: el streaming con inventario se entrega
--   solo; lo demás (recargas de juegos o sin inventario) queda en
--   pendientes YA PAGADO para entregarlo como siempre.
-- · Las renovaciones pagadas con saldo se aplican al instante.
-- · Si el administrador rechaza un pedido pagado con saldo, el dinero
--   regresa solo a su saldo.
-- · El saldo no es reembolsable: solo se usa en Samuel Store.
-- · Cada pedido con saldo lleva su propia referencia (SALDO-XXXXXXXX)
--   porque la tienda no permite repetir referencias.
--
-- El saldo SOLO cambia con estas funciones: nadie puede escribirlo desde
-- la página. No cambia create_order, create_renewal(s) ni la aprobación
-- normal de pedidos. Si algo falla, no se aplica nada.
-- Se puede correr otra vez sin perder saldos ni recargas.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------
create table if not exists public.wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance numeric(12,2) not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.wallet_topups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  reference_nc text not null,
  deposit_date date not null,
  receipt_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  credited numeric(12,2),
  note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists wallet_topups_user_idx on public.wallet_topups (user_id, created_at desc);
create index if not exists wallet_topups_status_idx on public.wallet_topups (status);

create table if not exists public.wallet_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(12,2) not null check (amount <> 0),
  kind text not null check (kind in ('topup', 'purchase', 'renewal', 'refund', 'adjust')),
  balance_after numeric(12,2) not null,
  topup_id uuid references public.wallet_topups(id) on delete set null,
  order_id uuid references public.orders(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists wallet_movements_user_idx on public.wallet_movements (user_id, created_at desc);
create index if not exists wallet_movements_order_idx on public.wallet_movements (order_id);

-- Cada quien ve solo lo suyo; el administrador ve todo. Nadie escribe directo.
alter table public.wallets enable row level security;
alter table public.wallet_topups enable row level security;
alter table public.wallet_movements enable row level security;

drop policy if exists "wallet read own or admin" on public.wallets;
create policy "wallet read own or admin" on public.wallets for select to authenticated
  using (user_id = (select auth.uid()) or public.ss_is_admin());
drop policy if exists "topups read own or admin" on public.wallet_topups;
create policy "topups read own or admin" on public.wallet_topups for select to authenticated
  using (user_id = (select auth.uid()) or public.ss_is_admin());
drop policy if exists "movements read own or admin" on public.wallet_movements;
create policy "movements read own or admin" on public.wallet_movements for select to authenticated
  using (user_id = (select auth.uid()) or public.ss_is_admin());

revoke all on public.wallets, public.wallet_topups, public.wallet_movements from anon;
revoke insert, update, delete, truncate, references, trigger
  on public.wallets, public.wallet_topups, public.wallet_movements from authenticated;
grant select on public.wallets, public.wallet_topups, public.wallet_movements to authenticated;

-- ---------------------------------------------------------------------
-- 2. Mover saldo (uso interno: nadie la puede llamar desde la página)
-- ---------------------------------------------------------------------
create or replace function public.ss_wallet_move(
  p_user uuid, p_amount numeric, p_kind text, p_topup uuid, p_order uuid, p_note text
) returns numeric language plpgsql security definer set search_path = '' as $$
declare v_balance numeric;
begin
  insert into public.wallets (user_id) values (p_user) on conflict (user_id) do nothing;
  select w.balance into v_balance from public.wallets w where w.user_id = p_user for update;
  if v_balance + p_amount < 0 then
    raise exception 'Saldo insuficiente: tienes Q%, necesitas Q%.', to_char(v_balance, 'FM999990.00'), to_char(-p_amount, 'FM999990.00');
  end if;
  update public.wallets set balance = balance + p_amount, updated_at = now() where user_id = p_user
  returning balance into v_balance;
  insert into public.wallet_movements (user_id, amount, kind, balance_after, topup_id, order_id, note)
  values (p_user, p_amount, p_kind, v_balance, p_topup, p_order, nullif(left(trim(coalesce(p_note, '')), 200), ''));
  return v_balance;
end;
$$;
revoke all on function public.ss_wallet_move(uuid, numeric, text, uuid, uuid, text) from public, anon, authenticated;

-- Las acciones internas (entregar y completar) se hacen "como sistema",
-- igual que cuando las hace el administrador, para que las protecciones de
-- pedidos no las bloqueen. Solo dura lo que dura la compra.
create or replace function public.ss_act_as_system()
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end;
$$;
revoke all on function public.ss_act_as_system() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Recargar saldo: el revendedor envía su depósito
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- 4. El administrador aprueba o rechaza una recarga
--    p_amount: lo que realmente llegó (si es distinto a lo que dijo el cliente).
-- ---------------------------------------------------------------------
create or replace function public.admin_review_topup(
  p_topup_id uuid, p_approve boolean, p_amount numeric default null, p_note text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t public.wallet_topups%rowtype;
  v_amount numeric;
  v_balance numeric;
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede revisar recargas.'; end if;
  select * into t from public.wallet_topups where id = p_topup_id for update;
  if not found then raise exception 'La recarga no existe.'; end if;
  if t.status <> 'pending' then raise exception 'Esta recarga ya fue revisada.'; end if;

  if not coalesce(p_approve, false) then
    update public.wallet_topups set status = 'rejected', reviewed_at = now(),
      note = nullif(left(trim(coalesce(p_note, '')), 200), '')
    where id = t.id;
    return jsonb_build_object('status', 'rejected');
  end if;

  v_amount := coalesce(p_amount, t.amount);
  if v_amount <= 0 or v_amount <> round(v_amount, 2) then raise exception 'Monto no válido.'; end if;
  v_balance := public.ss_wallet_move(t.user_id, v_amount, 'topup', t.id, null,
    coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Recarga ' || t.reference_nc));
  update public.wallet_topups set status = 'approved', credited = v_amount, reviewed_at = now(),
    note = nullif(left(trim(coalesce(p_note, '')), 200), '')
  where id = t.id;
  return jsonb_build_object('status', 'approved', 'credited', v_amount, 'balance', v_balance);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. El administrador corrige un saldo a mano (suma o resta, con motivo)
-- ---------------------------------------------------------------------
create or replace function public.admin_adjust_wallet(p_user_id uuid, p_amount numeric, p_note text)
returns numeric language plpgsql security definer set search_path = '' as $$
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede corregir saldos.'; end if;
  if p_amount is null or p_amount = 0 or p_amount <> round(p_amount, 2) then raise exception 'Escribe un monto válido.'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Escribe el motivo del ajuste.'; end if;
  if not exists (select 1 from public.profiles p where p.id = p_user_id) then raise exception 'El usuario no existe.'; end if;
  return public.ss_wallet_move(p_user_id, p_amount, 'adjust', null, null, p_note);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Entregar desde el inventario (uso interno). Mismo proceso que
--    "Aprobar pago y entregar" del administrador.
-- ---------------------------------------------------------------------
create or replace function public.ss_wallet_deliver(p_order_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_item record;
  v_acc public.streaming_accounts%rowtype;
  v_type text;
  v_today date := (now() at time zone 'America/Guatemala')::date;
  v_delivered integer := 0;
  i integer;
begin
  for v_item in
    select * from public.order_items oi
    where oi.order_id = p_order_id and oi.category = 'Streaming'
      and oi.renewal_of is null and oi.delivered_at is null and coalesce(oi.quantity, 1) > 1
  loop
    for i in 2..v_item.quantity loop
      insert into public.order_items
      select * from jsonb_populate_record(null::public.order_items,
        to_jsonb(v_item) || jsonb_build_object('id', gen_random_uuid(), 'quantity', 1, 'line_total', v_item.unit_price));
    end loop;
    update public.order_items set quantity = 1, line_total = unit_price where id = v_item.id;
  end loop;

  for v_item in
    select oi.id, oi.game_name, oi.product_name, oi.duration_days, p.stream_type as product_type, p.duration_days as product_days
    from public.order_items oi
    left join public.products p on p.id = oi.product_id
    where oi.order_id = p_order_id and oi.category = 'Streaming'
      and oi.renewal_of is null and oi.delivered_at is null
    order by oi.id
  loop
    v_type := coalesce(v_item.product_type, case when v_item.product_name ilike '%complet%' then 'full' else 'profile' end);
    select * into v_acc from public.streaming_accounts a
    where a.status = 'available'
      and lower(trim(a.platform)) = lower(trim(v_item.game_name))
      and a.stream_type = v_type
    order by a.created_at, a.id
    limit 1
    for update skip locked;
    if not found then raise exception 'Sin inventario de %.', v_item.game_name; end if;

    update public.order_items set
      delivery_email = v_acc.email,
      delivery_password = v_acc.password,
      delivery_profile = coalesce(nullif(trim(v_acc.profile_name), ''), case when v_type = 'full' then 'Cuenta completa' else 'Perfil' end),
      delivery_pin = nullif(trim(v_acc.pin), ''),
      valid_until = v_today + coalesce(v_item.duration_days, v_item.product_days, 30),
      delivered_at = now(),
      inventory_account_id = v_acc.id
    where id = v_item.id;

    update public.streaming_accounts
    set status = 'assigned', assigned_item_id = v_item.id, assigned_at = now(), updated_at = now()
    where id = v_acc.id;
    insert into public.streaming_account_events (account_id, item_id, event) values (v_acc.id, v_item.id, 'assigned');
    v_delivered := v_delivered + 1;
  end loop;

  if v_delivered = 0 then raise exception 'Nada que entregar.'; end if;
  update public.orders set status = 'completed' where id = p_order_id;
  return v_delivered;
end;
$$;
revoke all on function public.ss_wallet_deliver(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. Comprar con saldo
--    p_items = [{ "product_id": "...", "quantity": 1 }, ...]
--    Devuelve { order_id, total, balance, delivered, status }
-- ---------------------------------------------------------------------
create or replace function public.pay_order_with_balance(p_player_id text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_player text := trim(coalesce(p_player_id, ''));
  v_order_id uuid := gen_random_uuid();
  v_line jsonb;
  v_prod record;
  v_qty integer;
  v_total numeric := 0;
  v_contact text;
  v_all_streaming boolean := true;
  v_digits text;
  v_balance numeric;
  v_delivered integer := 0;
  v_status text := 'pending';
  v_reseller boolean;
  v_price numeric;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.'; end if;
  select p.role into v_role from public.profiles p where p.id = v_uid;
  if v_role is null then raise exception 'Completa tu registro para usar saldo.'; end if;
  v_reseller := v_role in ('reseller', 'admin');
  if v_player = '' then raise exception 'Escribe el ID de jugador o tu WhatsApp.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Tu carrito está vacío.'; end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Demasiados productos en un solo pedido.'; end if;

  -- Primera vuelta: validar productos y calcular el total con precios de la base de datos.
  for v_line in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_line->>'quantity')::integer, 0);
    if v_qty < 1 or v_qty > 50 then raise exception 'Cantidad no válida.'; end if;
    select pr.id, pr.category, pr.contact_type, pr.price, pr.reseller_price into v_prod
    from public.products pr where pr.id = (v_line->>'product_id')::uuid and pr.active = true;
    if not found then raise exception 'Uno de los productos ya no está disponible. Actualiza la página.'; end if;
    if v_contact is null then v_contact := coalesce(v_prod.contact_type, 'player_id');
    elsif v_contact <> coalesce(v_prod.contact_type, 'player_id') then
      raise exception 'Haz un pedido separado para cada tipo de producto.';
    end if;
    if v_prod.category <> 'Streaming' then v_all_streaming := false; end if;
    v_price := case when v_reseller then v_prod.reseller_price else v_prod.price end;
    if v_price is null or v_price <= 0 then raise exception 'Producto sin precio.'; end if;
    v_total := v_total + v_price * v_qty;
  end loop;

  if v_contact = 'whatsapp' then
    v_digits := regexp_replace(v_player, '\D', '', 'g');
    if not (length(v_digits) = 8 or length(v_digits) between 10 and 15) then
      raise exception 'Escribe un número de WhatsApp válido.';
    end if;
  end if;

  -- Pedido igual a uno normal, marcado como pagado con saldo.
  insert into public.orders (id, user_id, player_id, amount, reference_nc, deposit_date, receipt_path, status, created_at)
  values (v_order_id, v_uid, left(v_player, 60), v_total, 'SALDO-' || upper(left(v_order_id::text, 8)),
          (now() at time zone 'America/Guatemala')::date, 'saldo', 'pending', now());

  for v_line in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_line->>'quantity')::integer;
    select pr.* into v_prod from public.products pr where pr.id = (v_line->>'product_id')::uuid;
    v_price := case when v_reseller then v_prod.reseller_price else v_prod.price end;
    insert into public.order_items (id, order_id, product_id, game_name, product_name, player_id, quantity,
      unit_price, line_total, category, contact_type, duration_days, created_at)
    values (gen_random_uuid(), v_order_id, v_prod.id, coalesce(v_prod.game_name, 'Otros'),
      coalesce(nullif(trim(v_prod.detail), ''), v_prod.name), left(v_player, 60), v_qty,
      v_price, v_price * v_qty, v_prod.category,
      coalesce(v_prod.contact_type, 'player_id'), v_prod.duration_days, now());
  end loop;

  -- Cobrar (si no alcanza, se cancela todo y no se crea el pedido).
  v_balance := public.ss_wallet_move(v_uid, -v_total, 'purchase', null, v_order_id, 'Compra con saldo');

  -- Streaming con inventario: se entrega al instante. Si no alcanza el
  -- inventario, el pedido queda pagado en pendientes para entregarlo a mano.
  if v_all_streaming then
    perform public.ss_act_as_system();
    begin
      v_delivered := public.ss_wallet_deliver(v_order_id);
      v_status := 'completed';
    exception when others then
      v_delivered := 0;
      v_status := 'pending';
    end;
  end if;

  return jsonb_build_object('order_id', v_order_id, 'total', v_total, 'balance', v_balance,
                            'delivered', v_delivered, 'status', v_status);
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Renovar con saldo (una o varias cuentas). Se aplica al instante.
--    Mismas reglas que create_renewals.
-- ---------------------------------------------------------------------
create or replace function public.renew_with_balance(p_item_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_today date := (now() at time zone 'America/Guatemala')::date;
  v_ids uuid[];
  v_id uuid;
  v_item record;
  v_prod record;
  v_days int;
  v_total numeric := 0;
  v_player text;
  v_order_id uuid := gen_random_uuid();
  v_label text;
  v_balance numeric;
  v_reseller boolean;
  v_price numeric;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.'; end if;
  select p.role into v_role from public.profiles p where p.id = v_uid;
  if v_role is null then raise exception 'Completa tu registro para usar saldo.'; end if;
  v_reseller := v_role in ('reseller', 'admin');

  select array_agg(distinct x) into v_ids from unnest(coalesce(p_item_ids, '{}'::uuid[])) x where x is not null;
  if v_ids is null or cardinality(v_ids) = 0 then raise exception 'Elige al menos una cuenta para renovar.'; end if;
  if cardinality(v_ids) > 50 then raise exception 'Puedes renovar hasta 50 cuentas a la vez.'; end if;

  foreach v_id in array v_ids loop
    select oi.* into v_item
    from public.order_items oi join public.orders o on o.id = oi.order_id
    where oi.id = v_id and o.user_id = v_uid and o.status = 'completed'
      and oi.category = 'Streaming' and oi.renewal_of is null and oi.valid_until is not null
    for update of oi;
    if not found then raise exception 'Una de las cuentas elegidas no se encontró.'; end if;
    v_label := v_item.game_name || coalesce(' ' || nullif(v_item.delivery_profile, ''), '');
    if v_item.access_revoked_at is not null then raise exception '%: esta cuenta ya finalizó y no se puede renovar.', v_label; end if;
    v_days := v_item.valid_until - v_today;
    if v_days < 1 or v_days > 5 then raise exception '%: solo se puede renovar de 5 a 1 días antes del vencimiento.', v_label; end if;
    if exists (
      select 1 from public.order_items r join public.orders ro on ro.id = r.order_id
      where r.renewal_of = v_item.id and ro.status in ('pending', 'payment_confirmed', 'processing')
    ) then
      raise exception '%: ya tiene una renovación en revisión.', v_label;
    end if;
    select pr.id, pr.price, pr.reseller_price into v_prod from public.products pr where pr.id = v_item.product_id and pr.active = true;
    if not found then raise exception '%: este servicio ya no está disponible para renovar.', v_label; end if;
    v_total := v_total + case when v_reseller then v_prod.reseller_price else v_prod.price end;
    v_player := coalesce(v_player, v_item.player_id);
  end loop;

  insert into public.orders (id, user_id, player_id, amount, reference_nc, deposit_date, receipt_path, status, created_at)
  values (v_order_id, v_uid, v_player, v_total, 'SALDO-' || upper(left(v_order_id::text, 8)), v_today, 'saldo', 'pending', now());

  foreach v_id in array v_ids loop
    select oi.* into v_item from public.order_items oi where oi.id = v_id;
    select pr.id, pr.duration_days, pr.price, pr.reseller_price into v_prod from public.products pr where pr.id = v_item.product_id;
    v_price := case when v_reseller then v_prod.reseller_price else v_prod.price end;
    insert into public.order_items (id, order_id, product_id, game_name, product_name, player_id, quantity,
      unit_price, line_total, category, contact_type, duration_days, renewal_of, created_at)
    values (gen_random_uuid(), v_order_id, v_prod.id, v_item.game_name, v_item.product_name, v_item.player_id, 1,
      v_price, v_price, 'Streaming', 'whatsapp',
      coalesce(v_item.duration_days, v_prod.duration_days), v_item.id, now());
  end loop;

  v_balance := public.ss_wallet_move(v_uid, -v_total, 'renewal', null, v_order_id,
    'Renovación de ' || cardinality(v_ids) || ' cuenta' || case when cardinality(v_ids) = 1 then '' else 's' end);

  -- Completar = la renovación se aplica (apply_renewal_on_complete suma los días).
  perform public.ss_act_as_system();
  update public.orders set status = 'completed' where id = v_order_id;

  return jsonb_build_object('order_id', v_order_id, 'total', v_total, 'balance', v_balance, 'renewed', cardinality(v_ids));
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Si el administrador rechaza un pedido pagado con saldo, se devuelve.
-- ---------------------------------------------------------------------
create or replace function public.ss_wallet_refund_on_reject()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_owed numeric;
begin
  if new.status in ('rejected', 'cancelled') and old.status not in ('rejected', 'cancelled') then
    select -coalesce(sum(m.amount), 0) into v_owed
    from public.wallet_movements m
    where m.order_id = new.id and m.kind in ('purchase', 'renewal', 'refund');
    if v_owed > 0 then
      perform public.ss_wallet_move(new.user_id, v_owed, 'refund', null, new.id, 'Devolución por pedido rechazado');
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.ss_wallet_refund_on_reject() from public, anon, authenticated;
drop trigger if exists ss_wallet_refund_on_reject on public.orders;
create trigger ss_wallet_refund_on_reject after update of status on public.orders
  for each row execute function public.ss_wallet_refund_on_reject();

-- ---------------------------------------------------------------------
-- 10. Permisos
-- ---------------------------------------------------------------------
revoke all on function public.request_wallet_topup(numeric, text, date, text) from public, anon;
revoke all on function public.admin_review_topup(uuid, boolean, numeric, text) from public, anon;
revoke all on function public.admin_adjust_wallet(uuid, numeric, text) from public, anon;
revoke all on function public.pay_order_with_balance(text, jsonb) from public, anon;
revoke all on function public.renew_with_balance(uuid[]) from public, anon;
grant execute on function public.request_wallet_topup(numeric, text, date, text) to authenticated;
grant execute on function public.admin_review_topup(uuid, boolean, numeric, text) to authenticated;
grant execute on function public.admin_adjust_wallet(uuid, numeric, text) to authenticated;
grant execute on function public.pay_order_with_balance(text, jsonb) to authenticated;
grant execute on function public.renew_with_balance(uuid[]) to authenticated;

commit;

notify pgrst, 'reload schema';
