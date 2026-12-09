-- =====================================================================
-- TIENDA REAL · Archivo 17 · Entrega parcial y planes de streaming
--
-- 1. Entrega parcial: si un pedido trae dos plataformas y solo una tiene
--    cuentas en inventario, esa se entrega al instante y el pedido queda
--    en Pedidos solo por lo que falta. Si no consigues lo que falta, lo
--    cancelas y se devuelve al saldo solo eso.
-- 2. Planes: un producto puede tener plan (Ej. HBO Max "Platino" o
--    "Estándar"). Sus cuentas en el inventario se guardan como
--    "HBO Max · Platino" y solo se entregan a quien compró ese plan.
--    Los productos sin plan funcionan igual que antes.
-- 3. Cambiar precio de un pedido (descuentos por WhatsApp): solo bajarlo.
--    Si se pagó con saldo, la diferencia regresa al saldo del cliente.
--    No cambia los precios de la tienda.
--
-- Necesita los archivos 2, 12 y 13. Se puede repetir.
-- =====================================================================
begin;

alter table public.products add column if not exists plan text;

-- Nombre con el que se guardan en el inventario las cuentas de un producto.
create or replace function public.ss_inventory_platform(p_game text, p_plan text)
returns text language sql immutable set search_path = '' as $$
  select trim(coalesce(p_game, '')) || case when nullif(trim(coalesce(p_plan, '')), '') is null then '' else ' · ' || trim(p_plan) end;
$$;

-- Para comparar nombres de plataforma sin importar mayúsculas, espacios ni
-- el separador: "HBO Max · Platino" = "HBO Max Platino" = "hbo max - platino".
create or replace function public.ss_inventory_key(p_platform text)
returns text language sql immutable set search_path = '' as $$
  select lower(trim(regexp_replace(coalesce(p_platform, ''), '(\s*[·•|–-]\s*)|\s+', ' ', 'g')));
$$;

-- Conteo de inventario (lo usa la tienda): agrupado con la misma regla.
create or replace function public.streaming_stock()
returns table (platform text, stream_type text, available integer, total integer)
language sql stable security definer set search_path = '' as $$
  select min(trim(a.platform)) as platform,
         a.stream_type,
         count(*) filter (where a.status = 'available')::int as available,
         count(*) filter (where a.status <> 'disabled')::int as total
  from public.streaming_accounts a
  group by public.ss_inventory_key(a.platform), a.stream_type
$$;

-- ---------------------------------------------------------------------
-- Entrega desde el inventario (uso interno): entrega cada línea que tenga
-- cuenta disponible y deja las demás. Devuelve cuántas entregó y cuántas
-- faltan. Si ya no falta nada, el pedido queda completado.
-- ---------------------------------------------------------------------
create or replace function public.ss_deliver_available(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_item record;
  v_acc public.streaming_accounts%rowtype;
  v_type text;
  v_platform text;
  v_today date := (now() at time zone 'America/Guatemala')::date;
  v_delivered integer := 0;
  v_missing integer := 0;
  i integer;
begin
  -- Una línea con cantidad 3 se divide en 3 líneas de 1.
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
    select oi.id, oi.game_name, oi.product_name, oi.duration_days,
           p.stream_type as product_type, p.duration_days as product_days, p.plan
    from public.order_items oi
    left join public.products p on p.id = oi.product_id
    where oi.order_id = p_order_id and oi.category = 'Streaming'
      and oi.renewal_of is null and oi.delivered_at is null
    order by oi.id
  loop
    v_type := coalesce(v_item.product_type, case when v_item.product_name ilike '%complet%' then 'full' else 'profile' end);
    v_platform := public.ss_inventory_platform(v_item.game_name, v_item.plan);

    select * into v_acc from public.streaming_accounts a
    where a.status = 'available'
      and public.ss_inventory_key(a.platform) = public.ss_inventory_key(v_platform)
      and a.stream_type = v_type
    order by a.created_at, a.id
    limit 1
    for update skip locked;

    if not found then
      v_missing := v_missing + 1;
      continue;
    end if;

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

  if v_missing = 0 and v_delivered > 0 then
    update public.orders set status = 'completed' where id = p_order_id;
  end if;
  return jsonb_build_object('delivered', v_delivered, 'missing', v_missing);
end;
$$;
revoke all on function public.ss_deliver_available(uuid) from public, anon, authenticated;

-- Compra con saldo: entrega lo que haya (ya no "todo o nada").
create or replace function public.ss_wallet_deliver(p_order_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  r := public.ss_deliver_available(p_order_id);
  return (r->>'delivered')::integer;
end;
$$;
revoke all on function public.ss_wallet_deliver(uuid) from public, anon, authenticated;

-- Administrador: "Entregar del inventario" entrega lo que haya. Si falta
-- algo, avisa y el pedido sigue en Pedidos solo por eso.
create or replace function public.approve_order_with_inventory(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  r jsonb;
begin
  if not public.ss_is_admin() then
    raise exception 'Solo el administrador puede aprobar pedidos.';
  end if;
  select o.status into v_status from public.orders o where o.id = p_order_id for update;
  if not found then raise exception 'El pedido no existe.'; end if;
  if v_status <> 'pending' then
    raise exception 'Este pedido ya fue procesado (estado: %).', v_status;
  end if;
  r := public.ss_deliver_available(p_order_id);
  if (r->>'delivered')::integer = 0 and (r->>'missing')::integer > 0 then
    raise exception 'Sin inventario para este pedido. Agrega cuentas o entrégalo manualmente.';
  end if;
  -- Pedido sin líneas de streaming por entregar: se completa como antes.
  if (r->>'delivered')::integer = 0 and (r->>'missing')::integer = 0 then
    update public.orders set status = 'completed' where id = p_order_id;
  end if;
  return r;
end;
$$;

-- Entrega a mano: ahora puede ser solo una parte. El pedido se completa
-- cuando ya no queda ninguna cuenta por entregar.
create or replace function public.admin_deliver_order(p_order_id uuid, p_deliveries jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  d jsonb;
  v_count integer := 0;
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede entregar pedidos.'; end if;
  select o.status into v_status from public.orders o where o.id = p_order_id for update;
  if not found then raise exception 'El pedido no existe.'; end if;
  if v_status <> 'pending' then raise exception 'Este pedido ya fue procesado (estado: %).', v_status; end if;

  for d in select * from jsonb_array_elements(coalesce(p_deliveries, '[]'::jsonb)) loop
    if coalesce(trim(d->>'email'), '') = '' or coalesce(d->>'password', '') = ''
       or coalesce(trim(d->>'profile'), '') = '' or coalesce(d->>'valid_until', '') = '' then
      raise exception 'Completa correo, contraseña, perfil y fecha en cada perfil.';
    end if;
    update public.order_items set
      delivery_email = trim(d->>'email'),
      delivery_password = trim(d->>'password'),
      delivery_profile = trim(d->>'profile'),
      delivery_pin = nullif(trim(coalesce(d->>'pin', '')), ''),
      valid_until = (d->>'valid_until')::date,
      delivered_at = now()
    where id = (d->>'item_id')::uuid and order_id = p_order_id
      and category = 'Streaming' and renewal_of is null and delivered_at is null;
    if not found then raise exception 'Una de las líneas no pertenece a este pedido o ya fue entregada.'; end if;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then raise exception 'No hay cuentas para entregar.'; end if;
  if not exists (select 1 from public.order_items oi where oi.order_id = p_order_id and oi.category = 'Streaming'
                 and oi.renewal_of is null and oi.delivered_at is null) then
    update public.orders set status = 'completed' where id = p_order_id;
  end if;
end;
$$;

-- Cancelar lo que falta de un pedido con saldo: devuelve al saldo solo las
-- cuentas sin entregar, las quita del pedido y lo deja completado con lo
-- que sí se entregó.
create or replace function public.admin_cancel_undelivered(p_order_id uuid)
returns numeric language plpgsql security definer set search_path = '' as $$
declare
  v_order record;
  v_refund numeric;
  v_names text;
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede hacer esto.'; end if;
  select o.* into v_order from public.orders o where o.id = p_order_id for update;
  if not found then raise exception 'El pedido no existe.'; end if;
  if v_order.status <> 'pending' then raise exception 'Este pedido ya fue procesado.'; end if;
  if coalesce(v_order.receipt_path, '') <> 'saldo' then raise exception 'Solo para pedidos pagados con saldo.'; end if;
  if not exists (select 1 from public.order_items oi where oi.order_id = p_order_id and oi.delivered_at is not null) then
    raise exception 'No se ha entregado nada de este pedido: usa «Rechazar y devolver saldo».';
  end if;

  select coalesce(sum(oi.line_total), 0), string_agg(oi.game_name, ', ')
    into v_refund, v_names
  from public.order_items oi
  where oi.order_id = p_order_id and oi.category = 'Streaming' and oi.renewal_of is null and oi.delivered_at is null;
  if v_refund <= 0 then raise exception 'No hay nada pendiente que cancelar.'; end if;

  perform public.ss_act_as_system();
  perform public.ss_wallet_move(v_order.user_id, v_refund, 'refund', null, p_order_id, 'Devolución: sin cuenta para ' || v_names);
  delete from public.order_items oi
  where oi.order_id = p_order_id and oi.category = 'Streaming' and oi.renewal_of is null and oi.delivered_at is null;
  update public.orders set amount = amount - v_refund, status = 'completed' where id = p_order_id;
  return v_refund;
end;
$$;
revoke all on function public.admin_cancel_undelivered(uuid) from public, anon;
grant execute on function public.admin_cancel_undelivered(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Cambiar precio de un pedido (descuento)
-- ---------------------------------------------------------------------
alter table public.orders
  add column if not exists original_amount numeric,
  add column if not exists discount_note text;

create or replace function public.admin_set_order_price(p_order_id uuid, p_new_total numeric, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order record;
  v_new numeric := round(coalesce(p_new_total, 0), 2);
  v_diff numeric;
  v_ratio numeric;
  v_last uuid;
  v_sum numeric;
  v_refund numeric := 0;
  v_ref text;
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede hacer esto.'; end if;
  select o.* into v_order from public.orders o where o.id = p_order_id for update;
  if not found then raise exception 'El pedido no existe.'; end if;
  if v_order.status in ('rejected', 'cancelled') then raise exception 'Ese pedido fue rechazado o cancelado.'; end if;
  if v_new <= 0 then raise exception 'El precio debe ser mayor que Q0.'; end if;
  if v_new >= v_order.amount then raise exception 'Solo se puede bajar el precio (ahora es Q%).', to_char(v_order.amount, 'FM999990.00'); end if;

  v_diff := v_order.amount - v_new;
  v_ratio := v_new / v_order.amount;
  v_ref := 'SS-' || upper(left(replace(v_order.id::text, '-', ''), 8));

  perform public.ss_act_as_system();
  -- Repartir el descuento entre las líneas (para que la ganancia cuadre).
  update public.order_items set
    line_total = round(line_total * v_ratio, 2),
    unit_price = round(round(line_total * v_ratio, 2) / greatest(coalesce(quantity, 1), 1), 2)
  where order_id = p_order_id;
  select coalesce(sum(line_total), 0) into v_sum from public.order_items where order_id = p_order_id;
  if v_sum > 0 and v_sum <> v_new then
    select id into v_last from public.order_items where order_id = p_order_id order by line_total desc, id limit 1;
    update public.order_items set line_total = line_total + (v_new - v_sum),
      unit_price = round((line_total + (v_new - v_sum)) / greatest(coalesce(quantity, 1), 1), 2)
    where id = v_last;
  end if;

  update public.orders set
    original_amount = coalesce(original_amount, amount),
    amount = v_new,
    discount_note = nullif(left(trim(coalesce(p_note, '')), 120), '')
  where id = p_order_id;

  -- Pagado con saldo: la diferencia regresa al saldo.
  if coalesce(v_order.receipt_path, '') = 'saldo' then
    perform public.ss_wallet_move(v_order.user_id, v_diff, 'refund', null, p_order_id,
      'Descuento en pedido ' || v_ref || coalesce(': ' || nullif(trim(coalesce(p_note, '')), ''), ''));
    v_refund := v_diff;
  end if;
  return jsonb_build_object('amount', v_new, 'discount', v_diff, 'refunded', v_refund);
end;
$$;
revoke all on function public.admin_set_order_price(uuid, numeric, text) from public, anon;
grant execute on function public.admin_set_order_price(uuid, numeric, text) to authenticated;

-- ---------------------------------------------------------------------
-- Comprar con saldo (igual que el archivo 13, con entrega parcial)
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

  -- Entrega parcial: lo que tiene inventario llega al instante; si falta
  -- algo, el pedido queda pendiente solo por eso.
  if v_all_streaming then
    perform public.ss_act_as_system();
    begin
      v_delivered := public.ss_wallet_deliver(v_order_id);
    exception when others then
      v_delivered := 0;
    end;
    select o.status into v_status from public.orders o where o.id = v_order_id;
  end if;

  return jsonb_build_object('order_id', v_order_id, 'total', v_total, 'balance', v_balance,
                            'delivered', v_delivered, 'status', v_status);
end;
$$;

commit;

notify pgrst, 'reload schema';
