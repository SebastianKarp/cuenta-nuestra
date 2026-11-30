-- =====================================================================
-- Cuenta Nuestra - funciones de API
--
-- Un gasto y sus partes tienen que nacer juntos o no nacer: si se insertaran
-- con dos llamadas HTTP, la primera podria quedar hecha y la segunda fallar,
-- dejando un gasto sin reparto. Por eso todo lo que toca mas de una tabla
-- entra por una funcion, que es una transaccion sola.
-- =====================================================================

-- Este archivo se puede volver a correr entero. Primero se borran las funciones
-- api_* que existan: si alguna cambia de firma, "create or replace" dejaria la
-- version vieja viva como sobrecarga y las llamadas quedarian ambiguas.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'api\_%'
  loop
    execute format('drop function if exists %s', r.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Crear grupo (con sus categorias por defecto) y unirse por codigo
-- ---------------------------------------------------------------------

-- SECURITY DEFINER porque el usuario todavia no es miembro y las policies de
-- group_members exigen serlo. Los chequeos se hacen aca adentro, a mano.
create or replace function public.api_create_group(
  p_name     text,
  p_currency text default 'ARS'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_group_id uuid;
begin
  if v_uid is null then
    raise exception 'Hay que iniciar sesión.' using errcode = '42501';
  end if;

  insert into public.groups (name, currency, created_by)
  values (trim(p_name), upper(p_currency), v_uid)
  returning id into v_group_id;

  insert into public.group_members (group_id, user_id, role)
  values (v_group_id, v_uid, 'owner');

  insert into public.categories (group_id, name, emoji, color, sort_order) values
    (v_group_id, 'Supermercado',  '🛒', '#4F86F7',  0),
    (v_group_id, 'Comida afuera', '🍕', '#F2994A',  1),
    (v_group_id, 'Hogar',         '🏠', '#56C1A0',  2),
    (v_group_id, 'Servicios',     '💡', '#F2C94C',  3),
    (v_group_id, 'Transporte',    '🚌', '#9B84EC',  4),
    (v_group_id, 'Salud',         '💊', '#EB5757',  5),
    (v_group_id, 'Ocio',          '🎬', '#EC72B8',  6),
    (v_group_id, 'Mascotas',      '🐾', '#B08968',  7),
    (v_group_id, 'Regalos',       '🎁', '#6FCF97',  8),
    (v_group_id, 'Otros',         '💸', '#8A93A6',  9);

  return v_group_id;
end;
$$;

create or replace function public.api_create_invite(p_group_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  -- 31 simbolos, sin los que se confunden al dictarlos.
  c_alfabeto constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_uid  uuid := auth.uid();
  v_code text;
  v_hex  text;
begin
  if not public.is_group_member(p_group_id) then
    raise exception 'No pertenecemos a ese grupo.' using errcode = '42501';
  end if;

  -- Codigo corto, para dictar por telefono sin dudas: sin 0/O ni 1/I/L.
  --
  -- Usa gen_random_uuid(), que es del nucleo de Postgres y tiene aleatoriedad
  -- fuerte. Antes esto usaba gen_random_bytes(), de pgcrypto: Supabase instala
  -- esa extension en el esquema `extensions`, y como esta funcion fija
  -- search_path = public -obligatorio al ser SECURITY DEFINER- no la encontraba
  -- y fallaba con "function gen_random_bytes(integer) does not exist".
  loop
    v_hex := replace(gen_random_uuid()::text, '-', '');
    v_code := '';
    for i in 0..5 loop
      v_code := v_code || substr(
        c_alfabeto,
        1 + (('x' || substr(v_hex, i * 2 + 1, 2))::bit(8)::int % length(c_alfabeto)),
        1
      );
    end loop;
    exit when not exists (select 1 from public.group_invites where code = v_code);
  end loop;

  insert into public.group_invites (code, group_id, created_by, expires_at)
  values (v_code, p_group_id, v_uid, now() + interval '7 days');

  return v_code;
end;
$$;

create or replace function public.api_join_group(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_invite public.group_invites%rowtype;
begin
  if v_uid is null then
    raise exception 'Hay que iniciar sesión.' using errcode = '42501';
  end if;

  select * into v_invite
  from public.group_invites
  where code = upper(trim(p_code))
  for update;

  if not found then
    raise exception 'Ese código no existe.' using errcode = 'P0002';
  end if;
  if v_invite.expires_at < now() then
    raise exception 'Ese código venció. Pedile uno nuevo.' using errcode = 'P0002';
  end if;
  if v_invite.used_at is not null and v_invite.used_by <> v_uid then
    raise exception 'Ese código ya fue usado.' using errcode = 'P0002';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (v_invite.group_id, v_uid, 'member')
  on conflict (group_id, user_id) do nothing;

  update public.group_invites
  set used_by = v_uid, used_at = now()
  where code = v_invite.code;

  return v_invite.group_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Gastos
-- ---------------------------------------------------------------------

create or replace function public.assert_shares_are_members(p_group_id uuid, p_shares jsonb)
returns void
language plpgsql
stable
set search_path = public
as $$
declare
  v_outsider uuid;
begin
  if jsonb_typeof(p_shares) <> 'array' or jsonb_array_length(p_shares) = 0 then
    raise exception 'El gasto necesita al menos un participante.' using errcode = '22023';
  end if;

  select (s->>'user_id')::uuid into v_outsider
  from jsonb_array_elements(p_shares) s
  where not exists (
    select 1 from public.group_members m
    where m.group_id = p_group_id and m.user_id = (s->>'user_id')::uuid
  )
  limit 1;

  if v_outsider is not null then
    raise exception 'Hay alguien en el reparto que no pertenece al grupo.' using errcode = '42501';
  end if;
end;
$$;

/**
 * Alta de gasto. Idempotente por (group_id, client_key): si el celular reintenta
 * el envio porque se corto la señal, devuelve el mismo gasto en vez de duplicarlo.
 *
 * p_shares: [{"user_id": "...", "share_cents": 5000, "weight": 50}]
 * La suma de share_cents tiene que dar exactamente p_amount_cents; el constraint
 * trigger diferido lo verifica al cerrar la transaccion.
 */
create or replace function public.api_create_expense(
  p_group_id     uuid,
  p_description  text,
  p_amount_cents bigint,
  p_currency     text,
  p_paid_by      uuid,
  p_spent_at     date,
  p_split_mode   text,
  p_shares       jsonb,
  p_client_key   uuid,
  p_category_id  uuid    default null,
  p_bucket_id    uuid    default null,
  p_fx_rate      numeric default 1,
  p_notes        text    default null,
  p_source       text    default 'app',
  p_recurring_id uuid    default null,
  p_receipt_path text    default null,
  p_kind         text    default 'expense'
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid        uuid := auth.uid();
  v_expense_id uuid;
begin
  if not public.is_group_member(p_group_id) then
    raise exception 'No pertenecemos a ese grupo.' using errcode = '42501';
  end if;

  select id into v_expense_id
  from public.expenses
  where group_id = p_group_id and client_key = p_client_key;

  if v_expense_id is not null then
    return v_expense_id;  -- reintento: ya estaba cargado
  end if;

  perform public.assert_shares_are_members(p_group_id, p_shares);

  insert into public.expenses (
    group_id, bucket_id, category_id, description, amount_cents, currency, fx_rate,
    paid_by, spent_at, split_mode, notes, source, receipt_path, recurring_id,
    client_key, created_by, kind
  ) values (
    p_group_id, p_bucket_id, p_category_id, trim(p_description), p_amount_cents,
    upper(p_currency), p_fx_rate, p_paid_by, p_spent_at, p_split_mode, p_notes,
    p_source, p_receipt_path, p_recurring_id, p_client_key, v_uid,
    coalesce(p_kind, 'expense')
  )
  returning id into v_expense_id;

  insert into public.expense_shares (expense_id, user_id, share_cents, weight)
  select v_expense_id,
         (s->>'user_id')::uuid,
         (s->>'share_cents')::bigint,
         coalesce((s->>'weight')::numeric, 1)
  from jsonb_array_elements(p_shares) s;

  return v_expense_id;
end;
$$;

create or replace function public.api_update_expense(
  p_expense_id   uuid,
  p_description  text,
  p_amount_cents bigint,
  p_currency     text,
  p_paid_by      uuid,
  p_spent_at     date,
  p_split_mode   text,
  p_shares       jsonb,
  p_category_id  uuid    default null,
  p_bucket_id    uuid    default null,
  p_fx_rate      numeric default 1,
  p_notes        text    default null,
  p_kind         text    default 'expense'
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_group_id uuid;
begin
  select group_id into v_group_id from public.expenses where id = p_expense_id and deleted_at is null;
  if v_group_id is null then
    raise exception 'Ese gasto no existe o fue borrado.' using errcode = 'P0002';
  end if;
  if not public.is_group_member(v_group_id) then
    raise exception 'No pertenecemos a ese grupo.' using errcode = '42501';
  end if;

  perform public.assert_shares_are_members(v_group_id, p_shares);

  -- Reemplazamos el reparto entero. El trigger diferido valida la suma al commit,
  -- asi que el estado intermedio inconsistente no llega a persistir.
  delete from public.expense_shares where expense_id = p_expense_id;

  insert into public.expense_shares (expense_id, user_id, share_cents, weight)
  select p_expense_id,
         (s->>'user_id')::uuid,
         (s->>'share_cents')::bigint,
         coalesce((s->>'weight')::numeric, 1)
  from jsonb_array_elements(p_shares) s;

  update public.expenses set
    description  = trim(p_description),
    amount_cents = p_amount_cents,
    currency     = upper(p_currency),
    fx_rate      = p_fx_rate,
    paid_by      = p_paid_by,
    spent_at     = p_spent_at,
    split_mode   = p_split_mode,
    category_id  = p_category_id,
    bucket_id    = p_bucket_id,
    notes        = p_notes,
    kind         = coalesce(p_kind, 'expense')
  where id = p_expense_id;

  return p_expense_id;
end;
$$;

-- Borrado suave: el gasto sale de las cuentas pero queda el rastro de quien lo borro.
create or replace function public.api_delete_expense(p_expense_id uuid)
returns void
language sql
security invoker
set search_path = public
as $$
  update public.expenses set deleted_at = now()
  where id = p_expense_id and deleted_at is null;
$$;

create or replace function public.api_restore_expense(p_expense_id uuid)
returns void
language sql
security invoker
set search_path = public
as $$
  update public.expenses set deleted_at = null
  where id = p_expense_id and deleted_at is not null;
$$;

-- ---------------------------------------------------------------------
-- Saldar
-- ---------------------------------------------------------------------
create or replace function public.api_settle_up(
  p_group_id     uuid,
  p_from_user    uuid,
  p_to_user      uuid,
  p_amount_cents bigint,
  p_currency     text,
  p_client_key   uuid,
  p_settled_at   date default current_date,
  p_method       text default null,
  p_note         text default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_group_member(p_group_id) then
    raise exception 'No pertenecemos a ese grupo.' using errcode = '42501';
  end if;

  select id into v_id from public.settlements
  where group_id = p_group_id and client_key = p_client_key;
  if v_id is not null then
    return v_id;
  end if;

  insert into public.settlements (
    group_id, from_user, to_user, amount_cents, currency,
    method, settled_at, note, client_key, created_by
  ) values (
    p_group_id, p_from_user, p_to_user, p_amount_cents, upper(p_currency),
    p_method, p_settled_at, p_note, p_client_key, auth.uid()
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Permisos: la anon key solo puede llamar a estas funciones estando logueada,
-- y cada una vuelve a chequear la membresia por su cuenta.
-- ---------------------------------------------------------------------
revoke all on function public.api_create_group(text, text) from public;
revoke all on function public.api_create_invite(uuid) from public;
revoke all on function public.api_join_group(text) from public;
revoke all on function public.api_create_expense(
  uuid, text, bigint, text, uuid, date, text, jsonb, uuid, uuid, uuid, numeric, text, text, uuid, text, text
) from public;
revoke all on function public.api_update_expense(
  uuid, text, bigint, text, uuid, date, text, jsonb, uuid, uuid, numeric, text, text
) from public;
revoke all on function public.api_delete_expense(uuid) from public;
revoke all on function public.api_restore_expense(uuid) from public;
revoke all on function public.api_settle_up(uuid, uuid, uuid, bigint, text, uuid, date, text, text) from public;

grant execute on function public.api_create_group(text, text) to authenticated;
grant execute on function public.api_create_invite(uuid) to authenticated;
grant execute on function public.api_join_group(text) to authenticated;
grant execute on function public.api_create_expense(
  uuid, text, bigint, text, uuid, date, text, jsonb, uuid, uuid, uuid, numeric, text, text, uuid, text, text
) to authenticated;
grant execute on function public.api_update_expense(
  uuid, text, bigint, text, uuid, date, text, jsonb, uuid, uuid, numeric, text, text
) to authenticated;
grant execute on function public.api_delete_expense(uuid) to authenticated;
grant execute on function public.api_restore_expense(uuid) to authenticated;
grant execute on function public.api_settle_up(uuid, uuid, uuid, bigint, text, uuid, date, text, text) to authenticated;
