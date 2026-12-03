-- =====================================================================
-- TIENDA REAL · Archivo 13 · Arreglo: varias compras con saldo
--
-- La tienda no deja repetir la referencia de pago entre pedidos, y todos
-- los pedidos con saldo usaban "SALDO". Desde ahora cada uno lleva su
-- propia referencia (SALDO-XXXXXXXX). Solo cambia comprar y renovar con
-- saldo; no toca saldos, recargas ni pedidos. Se puede repetir.
-- =====================================================================
begin;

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

revoke all on function public.pay_order_with_balance(text, jsonb) from public, anon;
revoke all on function public.renew_with_balance(uuid[]) from public, anon;
grant execute on function public.pay_order_with_balance(text, jsonb) to authenticated;
grant execute on function public.renew_with_balance(uuid[]) to authenticated;

commit;

notify pgrst, 'reload schema';
