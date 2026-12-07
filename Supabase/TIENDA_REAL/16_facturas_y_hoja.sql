-- =====================================================================
-- TIENDA REAL · Archivo 16 · Facturación (FEL) y nuevas pestañas de la hoja
--
-- 1. Facturación: el cliente puede pedir factura (NIT o CF) y tú marcas
--    cada pedido entregado como facturado con el número de autorización
--    de la SAT. Empieza APAGADA: la enciendes en Admin → Facturas cuando
--    ya estés inscrito (una vez encendida ya no se apaga). Mientras esté
--    apagada, la tienda funciona igual.
-- 2. Hoja de Google: pestañas Recargas y Facturación.
-- 3. Panel: ganancia en Ventas, costo en Productos y tipo de cuenta en
--    Bancos (monetaria o ahorro). La ganancia necesita el archivo 11.
-- 4. Streaming por meses de calendario: 30 días = 1 mes (del 7 de
--    diciembre al 7 de enero), 60 = 2 meses, 90 = 3 meses. Aplica a
--    entregas y renovaciones nuevas; no cambia las fechas que ya existen.
--
-- Solo agrega columnas y funciones nuevas; no cambia pedidos, saldos ni
-- precios existentes. Necesita los archivos 4 y 12. Se puede repetir.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Ajuste de la tienda: facturación encendida o apagada
-- ---------------------------------------------------------------------
create table if not exists public.store_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.store_settings enable row level security;
-- Nadie lee ni escribe directo: solo por las funciones de abajo.
revoke all on table public.store_settings from anon, authenticated;

insert into public.store_settings (key, value)
values ('invoicing', '{"enabled": false, "since": null}'::jsonb)
on conflict (key) do nothing;

-- Datos de factura del pedido y los que el cliente deja guardados.
alter table public.orders
  add column if not exists invoice_nit text,
  add column if not exists invoice_name text,
  add column if not exists invoice_auth text,
  add column if not exists invoiced_at timestamptz;
-- invoice_asked: ya se le preguntó una vez (diga que sí o que no, no se le vuelve a preguntar).
alter table public.profiles
  add column if not exists invoice_nit text,
  add column if not exists invoice_name text,
  add column if not exists invoice_asked boolean not null default false;

create index if not exists orders_invoice_pending_idx on public.orders (completed_at)
  where status = 'completed' and invoice_auth is null;

-- ¿Está encendida la facturación? (la tienda lo lee para mostrar la casilla)
create or replace function public.ss_invoicing()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select s.value from public.store_settings s where s.key = 'invoicing'),
                  '{"enabled": false, "since": null}'::jsonb);
$$;
revoke all on function public.ss_invoicing() from public;
grant execute on function public.ss_invoicing() to anon, authenticated;

-- Encender (solo administrador, cuando ya estés inscrito en la SAT). Una vez
-- encendida NO se puede apagar. Se guarda la fecha: los pedidos de antes no
-- aparecen como "por facturar".
create or replace function public.admin_set_invoicing(p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cur jsonb; v_new jsonb;
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede hacer esto.'; end if;
  v_cur := public.ss_invoicing();
  if coalesce((v_cur->>'enabled')::boolean, false) and not coalesce(p_enabled, false) then
    raise exception 'La facturación ya está encendida y no se puede apagar.';
  end if;
  v_new := jsonb_build_object(
    'enabled', coalesce(p_enabled, false),
    'since', coalesce(v_cur->>'since', case when p_enabled then ((now() at time zone 'America/Guatemala')::date)::text end));
  insert into public.store_settings (key, value, updated_at) values ('invoicing', v_new, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return v_new;
end;
$$;
revoke all on function public.admin_set_invoicing(boolean) from public, anon;
grant execute on function public.admin_set_invoicing(boolean) to authenticated;

-- Valida y deja el NIT en un solo formato: 'CF', números con K opcional
-- (NIT, sin guion) o los 13 dígitos del DPI.
create or replace function public.ss_clean_nit(p_nit text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text := upper(regexp_replace(coalesce(p_nit, ''), '[\s\-\.]', '', 'g'));
begin
  if v in ('CF', 'C/F', 'CONSUMIDORFINAL') then return 'CF'; end if;
  if v !~ '^[0-9]{1,12}K?$' and v !~ '^[0-9]{13}$' then
    raise exception 'Escribe un NIT o DPI válido, o elige consumidor final (CF).';
  end if;
  return v;
end;
$$;

-- Mi preferencia de factura: asked = ya respondió; nit vacío = no quiere factura.
create or replace function public.my_invoice_defaults()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('nit', p.invoice_nit, 'name', p.invoice_name, 'asked', p.invoice_asked)
  from public.profiles p where p.id = auth.uid();
$$;
revoke all on function public.my_invoice_defaults() from public, anon;
grant execute on function public.my_invoice_defaults() to authenticated;

-- El cliente responde "sí, quiero factura" (con NIT o CF) o "no, gracias".
-- Se puede cambiar cuando quiera desde Mis pedidos. Los pedidos entregados
-- que todavía no tienen factura usan lo que tenga guardado.
create or replace function public.set_invoice_pref(p_want boolean, p_nit text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_nit text;
  v_name text := left(trim(coalesce(p_name, '')), 120);
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.'; end if;
  if coalesce(p_want, false) then
    v_nit := public.ss_clean_nit(p_nit);
    if v_nit = 'CF' then v_name := coalesce(nullif(v_name, ''), 'Consumidor final');
    elsif v_name = '' then raise exception 'Escribe el nombre que va en la factura.';
    end if;
  else
    v_nit := null; v_name := null;
  end if;
  perform public.ss_act_as_system();
  update public.profiles set invoice_nit = v_nit, invoice_name = v_name, invoice_asked = true where id = v_uid;
  return jsonb_build_object('nit', v_nit, 'name', v_name, 'asked', true);
end;
$$;
revoke all on function public.set_invoice_pref(boolean, text, text) from public, anon;
grant execute on function public.set_invoice_pref(boolean, text, text) to authenticated;

-- El cliente pide factura para un pedido suyo (también sirve para
-- renovaciones ya entregadas). Guarda los datos para la próxima vez.
create or replace function public.set_order_invoice(p_order_id uuid, p_nit text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_order record;
  v_nit text;
  v_name text := left(trim(coalesce(p_name, '')), 120);
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.'; end if;
  if not coalesce((public.ss_invoicing()->>'enabled')::boolean, false) then
    raise exception 'La facturación todavía no está disponible.';
  end if;
  select o.id, o.amount, o.status, o.invoice_auth into v_order
  from public.orders o where o.id = p_order_id and o.user_id = v_uid;
  if not found then raise exception 'No se encontró el pedido.'; end if;
  if v_order.status in ('rejected', 'cancelled') then raise exception 'Este pedido fue cancelado: no se factura.'; end if;
  if v_order.invoice_auth is not null then raise exception 'Este pedido ya fue facturado.'; end if;

  v_nit := public.ss_clean_nit(p_nit);
  if v_nit = 'CF' then
    if v_order.amount >= 2500 then
      raise exception 'Las compras de Q2,500 o más necesitan NIT o DPI (la SAT no permite CF).';
    end if;
    v_name := coalesce(nullif(v_name, ''), 'Consumidor final');
  elsif v_name = '' then
    raise exception 'Escribe el nombre que va en la factura.';
  end if;

  perform public.ss_act_as_system();
  update public.orders set invoice_nit = v_nit, invoice_name = v_name where id = v_order.id;
  update public.profiles set invoice_nit = v_nit, invoice_name = v_name, invoice_asked = true where id = v_uid;
  return jsonb_build_object('nit', v_nit, 'name', v_name);
end;
$$;
revoke all on function public.set_order_invoice(uuid, text, text) from public, anon;
grant execute on function public.set_order_invoice(uuid, text, text) to authenticated;

-- Lista para el administrador: pedidos entregados por facturar (desde que
-- se encendió) y los ya facturados de los últimos 60 días. Si el pedido no
-- trae datos de factura, usa los guardados del cliente o CF.
create or replace function public.admin_invoice_queue()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_since date;
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede ver esto.'; end if;
  v_since := nullif(public.ss_invoicing()->>'since', '')::date;
  return coalesce((
    select jsonb_agg(x order by x.facturado, x.entregado desc) from (
      select
        o.id,
        'SS-' || upper(left(replace(o.id::text, '-', ''), 8)) as numero,
        coalesce(nullif(trim(p.full_name), ''), 'Sin nombre') as cliente,
        coalesce(u.email, '') as correo,
        (coalesce(o.completed_at, o.created_at) at time zone 'America/Guatemala')::date::text as entregado,
        o.amount as total,
        coalesce(o.invoice_nit, p.invoice_nit, 'CF') as nit,
        coalesce(o.invoice_name, p.invoice_name, 'Consumidor final') as nombre,
        (o.invoice_nit is not null or p.invoice_nit is not null) as pidio_factura,
        o.invoice_auth as autorizacion,
        o.invoice_auth is not null as facturado,
        (o.invoiced_at at time zone 'America/Guatemala')::date::text as facturado_el,
        (select string_agg(oi.quantity || ' × ' || case when oi.product_name ilike oi.game_name || '%' then oi.product_name else oi.game_name || ' ' || oi.product_name end, ' · ' order by oi.created_at)
           from public.order_items oi where oi.order_id = o.id) as detalle
      from public.orders o
      left join public.profiles p on p.id = o.user_id
      left join auth.users u on u.id = o.user_id
      where o.status = 'completed'
        and (
          (o.invoice_auth is null and v_since is not null
             and (coalesce(o.completed_at, o.created_at) at time zone 'America/Guatemala')::date >= v_since)
          or (o.invoice_auth is not null and o.invoiced_at > now() - interval '60 days')
        )
      limit 500
    ) x
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_invoice_queue() from public, anon;
grant execute on function public.admin_invoice_queue() to authenticated;

-- Marcar uno o varios pedidos como facturados con el número de la SAT.
-- (Varios a la vez: ventas a CF menores de Q50 del mismo día, que se
-- pueden juntar en una sola factura.) Guarda el NIT y nombre usados.
create or replace function public.admin_mark_invoiced(p_order_ids uuid[], p_auth text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_auth text := left(trim(coalesce(p_auth, '')), 80); v_n integer;
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede hacer esto.'; end if;
  if v_auth = '' then raise exception 'Pega el número de autorización de la SAT.'; end if;
  if coalesce(cardinality(p_order_ids), 0) = 0 then raise exception 'Elige al menos un pedido.'; end if;
  perform public.ss_act_as_system();
  update public.orders o set
    invoice_auth = v_auth,
    invoiced_at = now(),
    invoice_nit = coalesce(o.invoice_nit, (select p.invoice_nit from public.profiles p where p.id = o.user_id), 'CF'),
    invoice_name = coalesce(o.invoice_name, (select p.invoice_name from public.profiles p where p.id = o.user_id), 'Consumidor final')
  where o.id = any(p_order_ids) and o.status = 'completed' and o.invoice_auth is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.admin_mark_invoiced(uuid[], text) from public, anon;
grant execute on function public.admin_mark_invoiced(uuid[], text) to authenticated;

-- Deshacer (por si te equivocaste de número).
create or replace function public.admin_unmark_invoiced(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede hacer esto.'; end if;
  perform public.ss_act_as_system();
  update public.orders set invoice_auth = null, invoiced_at = null where id = p_order_id;
end;
$$;
revoke all on function public.admin_unmark_invoiced(uuid) from public, anon;
grant execute on function public.admin_unmark_invoiced(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Hoja de Google · pestaña Recargas (para cuadrar con el banco)
-- ---------------------------------------------------------------------
create or replace function public.sheet_recargas(p_secret text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_month text := to_char(now() at time zone 'America/Guatemala', 'YYYY-MM');
begin
  perform public.ss_sheet_check(p_secret);
  return jsonb_build_object(
    'movimientos', coalesce((
      select jsonb_agg(x order by x.ts desc) from (
        select
          mv.created_at as ts,
          (mv.created_at at time zone 'America/Guatemala')::date::text as fecha,
          to_char(mv.created_at at time zone 'America/Guatemala', 'HH24:MI') as hora,
          coalesce(nullif(trim(p.full_name), ''), 'Sin nombre') as nombre,
          coalesce(u.email, '') as correo_registro,
          case when p.role = 'reseller' then 'Revendedor' else 'Cliente' end as tipo,
          mv.amount as monto,
          case when mv.kind = 'topup' then 'Recarga' when mv.amount > 0 then 'Recarga (admin)' else 'Se quitó' end as movimiento,
          coalesce(mv.note, '') as nota,
          mv.balance_after as saldo_despues
        from public.wallet_movements mv
        left join public.profiles p on p.id = mv.user_id
        left join auth.users u on u.id = mv.user_id
        where mv.kind in ('topup', 'adjust')
        order by mv.created_at desc
        limit 1000
      ) x
    ), '[]'::jsonb),
    'saldo_total', (select coalesce(sum(w.balance), 0) from public.wallets w
                    join public.profiles p on p.id = w.user_id where coalesce(p.role, '') <> 'admin'),
    'recargado_mes', (select coalesce(sum(mv.amount), 0) from public.wallet_movements mv
                      where mv.kind in ('topup', 'adjust') and mv.amount > 0
                        and to_char(mv.created_at at time zone 'America/Guatemala', 'YYYY-MM') = v_month),
    'gastado_mes', (select coalesce(-sum(mv.amount), 0) from public.wallet_movements mv
                    where mv.kind in ('purchase', 'renewal', 'refund')
                      and to_char(mv.created_at at time zone 'America/Guatemala', 'YYYY-MM') = v_month)
  );
end;
$$;
revoke all on function public.sheet_recargas(text) from public;
grant execute on function public.sheet_recargas(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Hoja de Google · pestaña Facturación
--    Entregado = pedidos completados (por mes de entrega).
--    Facturado = pedidos con número de autorización (por mes de factura).
-- ---------------------------------------------------------------------
create or replace function public.sheet_facturacion(p_secret text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_cfg jsonb := public.ss_invoicing();
  v_since date := nullif(v_cfg->>'since', '')::date;
begin
  perform public.ss_sheet_check(p_secret);
  return jsonb_build_object(
    'activada', coalesce((v_cfg->>'enabled')::boolean, false),
    'desde', v_since,
    'mes', to_char(now() at time zone 'America/Guatemala', 'YYYY-MM'),
    'anio', to_char(now() at time zone 'America/Guatemala', 'YYYY'),
    'mensual', coalesce((
      select jsonb_agg(m order by m.mes desc) from (
        select g.mes,
          coalesce((select sum(o.amount) from public.orders o where o.status = 'completed'
                    and to_char(coalesce(o.completed_at, o.created_at) at time zone 'America/Guatemala', 'YYYY-MM') = g.mes), 0) as entregado,
          coalesce((select count(*) from public.orders o where o.status = 'completed'
                    and to_char(coalesce(o.completed_at, o.created_at) at time zone 'America/Guatemala', 'YYYY-MM') = g.mes), 0) as pedidos,
          coalesce((select sum(o.amount) from public.orders o where o.invoice_auth is not null
                    and to_char(o.invoiced_at at time zone 'America/Guatemala', 'YYYY-MM') = g.mes), 0) as facturado,
          coalesce((select count(distinct o.invoice_auth) from public.orders o where o.invoice_auth is not null
                    and to_char(o.invoiced_at at time zone 'America/Guatemala', 'YYYY-MM') = g.mes), 0) as facturas
        from (
          select to_char(d, 'YYYY-MM') as mes
          from generate_series(date_trunc('month', now() at time zone 'America/Guatemala') - interval '11 months',
                               date_trunc('month', now() at time zone 'America/Guatemala'), interval '1 month') d
        ) g
      ) m
    ), '[]'::jsonb),
    'pendientes', coalesce((
      select jsonb_agg(x order by x.entregado) from (
        select
          'SS-' || upper(left(replace(o.id::text, '-', ''), 8)) as numero,
          (coalesce(o.completed_at, o.created_at) at time zone 'America/Guatemala')::date::text as entregado,
          coalesce(nullif(trim(p.full_name), ''), 'Sin nombre') as cliente,
          coalesce(o.invoice_nit, p.invoice_nit, 'CF') as nit,
          coalesce(o.invoice_name, p.invoice_name, 'Consumidor final') as nombre,
          o.amount as total
        from public.orders o left join public.profiles p on p.id = o.user_id
        where o.status = 'completed' and o.invoice_auth is null and v_since is not null
          and (coalesce(o.completed_at, o.created_at) at time zone 'America/Guatemala')::date >= v_since
        limit 500
      ) x
    ), '[]'::jsonb),
    'saldo_sin_gastar', (select coalesce(sum(w.balance), 0) from public.wallets w
                         join public.profiles p on p.id = w.user_id where coalesce(p.role, '') <> 'admin')
  );
end;
$$;
revoke all on function public.sheet_facturacion(text) from public;
grant execute on function public.sheet_facturacion(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Panel · Bancos: tipo de cuenta
-- ---------------------------------------------------------------------
alter table public.bank_accounts add column if not exists account_type text;
do $$ begin
  alter table public.bank_accounts add constraint bank_accounts_type_chk
    check (account_type is null or account_type in ('monetaria', 'ahorro'));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 5. Panel · Ganancia (Ventas) y costo de cada producto (Productos)
--    Costo de cada línea: el guardado al vender o, si no hay, el actual
--    del producto (igual que la hoja). Necesita el archivo 11.
-- ---------------------------------------------------------------------
create or replace function public.admin_ganancias(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede ver esto.'; end if;
  return (
    with l as (
      select oi.order_id, oi.product_id, oi.game_name, oi.product_name, coalesce(oi.quantity, 1) as qty,
             coalesce(oi.line_total, 0) as venta,
             coalesce(oi.unit_cost, pr.cost) * coalesce(oi.quantity, 1) as costo
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
      left join public.products pr on pr.id = oi.product_id
      where o.status = 'completed'
        and (coalesce(o.completed_at, o.created_at) at time zone 'America/Guatemala')::date between p_desde and p_hasta
    )
    select jsonb_build_object(
      'ventas', coalesce(sum(l.venta), 0),
      'pedidos', count(distinct l.order_id),
      'ventas_con_costo', coalesce(sum(l.venta) filter (where l.costo is not null), 0),
      'costo', coalesce(sum(l.costo), 0),
      'ganancia', coalesce(sum(l.venta - l.costo) filter (where l.costo is not null), 0),
      'lineas_sin_costo', count(*) filter (where l.costo is null),
      'productos', coalesce((
        select jsonb_agg(x order by x.ganancia desc nulls last) from (
          select case when l2.product_name ilike l2.game_name || '%' then l2.product_name else l2.game_name || ' ' || l2.product_name end as nombre,
                 sum(l2.qty) as unidades, sum(l2.venta) as ventas,
                 sum(l2.venta - l2.costo) filter (where l2.costo is not null) as ganancia,
                 bool_or(l2.costo is null) as falta_costo
          from l l2 group by 1
        ) x
      ), '[]'::jsonb)
    ) from l
  );
end;
$$;
revoke all on function public.admin_ganancias(date, date) from public, anon;
grant execute on function public.admin_ganancias(date, date) to authenticated;

create or replace function public.admin_product_costs()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede ver esto.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'cost', p.cost)) from public.products p), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_product_costs() from public, anon;
grant execute on function public.admin_product_costs() to authenticated;

create or replace function public.admin_set_product_cost(p_product_id uuid, p_cost numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.ss_is_admin() then raise exception 'Solo el administrador puede hacer esto.'; end if;
  if p_cost is not null and p_cost < 0 then raise exception 'El costo no puede ser negativo.'; end if;
  update public.products set cost = p_cost where id = p_product_id;
  if not found then raise exception 'Ese producto ya no existe.'; end if;
end;
$$;
revoke all on function public.admin_set_product_cost(uuid, numeric) from public, anon;
grant execute on function public.admin_set_product_cost(uuid, numeric) to authenticated;

-- ---------------------------------------------------------------------
-- 6. Streaming por meses de calendario
--    Las funciones de entrega y renovación suman días (30, 60, 90...).
--    Este paso, justo antes de guardar, cambia cada bloque de 30 días por
--    un mes de calendario: 7 dic + 30 días = 6 ene  →  7 ene.
--    Fin de mes: 31 ene + 1 mes = 28 feb (o 29 en año bisiesto).
-- ---------------------------------------------------------------------
create or replace function public.ss_calendar_months()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_base date;
  v_days integer;
begin
  if new.category is distinct from 'Streaming' or new.valid_until is null then return new; end if;
  if tg_op = 'UPDATE' and new.valid_until is not distinct from old.valid_until then return new; end if;
  -- Entrega: se cuenta desde hoy. Renovación: desde el vencimiento anterior.
  v_base := case when tg_op = 'UPDATE' and old.valid_until is not null then old.valid_until
                 else (now() at time zone 'America/Guatemala')::date end;
  v_days := new.valid_until - v_base;
  if v_days > 0 and v_days % 30 = 0 then
    new.valid_until := (v_base + make_interval(months => v_days / 30))::date;
  end if;
  return new;
end;
$$;
drop trigger if exists zz_ss_calendar_months on public.order_items;
create trigger zz_ss_calendar_months before insert or update of valid_until on public.order_items
  for each row execute function public.ss_calendar_months();

commit;

notify pgrst, 'reload schema';
