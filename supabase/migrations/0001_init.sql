-- =====================================================================
-- Cuenta Nuestra - esquema inicial
--
-- Principios que sostiene este archivo:
--   1. La plata son enteros (bigint) en centavos. Nunca float.
--   2. El balance no se guarda: se deriva de gastos + pagos.
--   3. La privacidad la garantiza la base, no el cliente: sin pertenecer al
--      grupo, ninguna fila es visible ni con la anon key en la mano.
--   4. Las partes de un gasto SIEMPRE suman el total del gasto. Lo garantiza
--      un constraint trigger diferido, no la buena voluntad de la app.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- Perfiles
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 60),
  avatar_url  text,
  created_at  timestamptz not null default now()
);

-- Cada usuario nuevo de auth obtiene su perfil automaticamente.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
      split_part(new.email, '@', 1),
      'Alguien'
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Grupos (la pareja) y membresias
-- ---------------------------------------------------------------------
create table public.groups (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 60),
  currency   text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id  uuid not null references public.groups(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  role      text not null default 'member' check (role in ('owner', 'member')),
  -- Reparto acordado por defecto, en basis points (6500 = 65%).
  -- Sirve cuando uno gana mas y no quieren discutir el porcentaje cada vez.
  default_share_bps int check (default_share_bps between 0 and 10000),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index on public.group_members (user_id);

create table public.group_invites (
  code       text primary key,
  group_id   uuid not null references public.groups(id) on delete cascade,
  created_by uuid not null references public.profiles(id),
  expires_at timestamptz not null,
  used_by    uuid references public.profiles(id),
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

create index on public.group_invites (group_id);

-- ---------------------------------------------------------------------
-- Categorias
-- ---------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 40),
  emoji       text not null default '💸',
  color       text not null default '#7C89F6',
  sort_order  int not null default 0,
  is_archived boolean not null default false
);

create index on public.categories (group_id);

-- ---------------------------------------------------------------------
-- Secciones especiales (vacaciones, mudanza, un regalo grande)
-- ---------------------------------------------------------------------
create table public.buckets (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups(id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 60),
  emoji        text not null default '🌴',
  starts_on    date,
  ends_on      date,
  budget_cents bigint check (budget_cents is null or budget_cents > 0),
  -- Una seccion puede llevarse en otra moneda: el viaje a Brasil se anota en reales.
  currency     text check (currency is null or currency ~ '^[A-Z]{3}$'),
  closed_at    timestamptz,
  created_by   uuid not null references public.profiles(id),
  created_at   timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create index on public.buckets (group_id);

-- ---------------------------------------------------------------------
-- Reglas de gastos recurrentes (alquiler, expensas, Netflix)
-- ---------------------------------------------------------------------
create table public.recurring_rules (
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null references public.groups(id) on delete cascade,
  description    text not null check (length(trim(description)) between 1 and 120),
  amount_cents   bigint not null check (amount_cents > 0),
  currency       text not null check (currency ~ '^[A-Z]{3}$'),
  category_id    uuid references public.categories(id) on delete set null,
  paid_by        uuid not null references public.profiles(id),
  split_mode     text not null check (split_mode in ('equal','percent','shares','exact')),
  -- { "<user_id>": peso } con el mismo significado que split_mode.
  split_config   jsonb not null default '{}'::jsonb,
  frequency      text not null check (frequency in ('weekly','monthly','yearly')),
  interval_count int not null default 1 check (interval_count between 1 and 24),
  -- monthly: 1..28, o -1 para "ultimo dia del mes".
  day_of_month   int check (day_of_month is null or day_of_month = -1 or day_of_month between 1 and 28),
  -- weekly: 0 = domingo.
  day_of_week    int check (day_of_week is null or day_of_week between 0 and 6),
  starts_on      date not null,
  ends_on        date,
  -- Compra en cuotas: cantidad total. null = se repite indefinidamente
  -- (alquiler, Netflix). Con un numero, la regla se apaga sola al llegar.
  installments   int check (installments is null or installments between 2 and 120),
  next_run_on    date not null,
  is_active      boolean not null default true,
  created_by     uuid not null references public.profiles(id),
  created_at     timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);

create index on public.recurring_rules (group_id);
create index on public.recurring_rules (next_run_on) where is_active;

-- ---------------------------------------------------------------------
-- Gastos
-- ---------------------------------------------------------------------
create table public.expenses (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups(id) on delete cascade,
  bucket_id    uuid references public.buckets(id) on delete set null,
  category_id  uuid references public.categories(id) on delete set null,
  description  text not null check (length(trim(description)) between 1 and 120),
  amount_cents bigint not null check (amount_cents > 0),
  currency     text not null check (currency ~ '^[A-Z]{3}$'),
  -- Tipo de cambio hacia la moneda del grupo, congelado al momento del gasto.
  -- Congelarlo importa: si manana cambia el dolar, lo que se gasto ayer no cambia.
  fx_rate      numeric(20,10) not null default 1 check (fx_rate > 0),
  paid_by      uuid not null references public.profiles(id),
  spent_at     date not null default current_date,
  split_mode   text not null check (split_mode in ('equal','percent','shares','exact')),
  notes        text check (notes is null or length(notes) <= 500),
  source       text not null default 'app'
                 check (source in ('app','whatsapp','telegram','recurring','import')),
  -- Un prestamo entre los dos mueve el balance igual que un gasto, pero no es
  -- consumo: queda afuera de las estadisticas para no ensuciar "en que se va la
  -- plata". Es el mismo mecanismo de reparto, solo cambia como se lo cuenta.
  kind         text not null default 'expense' check (kind in ('expense','loan')),
  receipt_path text,
  recurring_id uuid references public.recurring_rules(id) on delete set null,
  -- Clave generada en el celular: si el envio se reintenta por mala señal,
  -- el gasto no se duplica.
  client_key   uuid not null,
  created_by   uuid not null references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  unique (group_id, client_key)
);

create index on public.expenses (group_id, spent_at desc);
create index on public.expenses (group_id, category_id);
create index on public.expenses (bucket_id) where bucket_id is not null;

create table public.expense_shares (
  expense_id  uuid not null references public.expenses(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  share_cents bigint not null check (share_cents >= 0),
  -- El input original (porcentaje o partes), para reabrir el gasto y editarlo
  -- sin perder la intencion de quien lo cargo.
  weight      numeric(14,4) not null default 1,
  primary key (expense_id, user_id)
);

create index on public.expense_shares (user_id);

-- La invariante central de toda la app.
create or replace function public.check_expense_shares_sum()
returns trigger
language plpgsql
as $$
declare
  v_expense_id uuid;
  v_amount     bigint;
  v_sum        bigint;
  v_count      int;
begin
  v_expense_id := coalesce(new.expense_id, old.expense_id);

  select amount_cents into v_amount from public.expenses where id = v_expense_id;
  if v_amount is null then
    return null; -- el gasto se borro en la misma transaccion
  end if;

  select coalesce(sum(share_cents), 0), count(*)
    into v_sum, v_count
    from public.expense_shares where expense_id = v_expense_id;

  if v_count = 0 then
    raise exception 'El gasto % no tiene participantes.', v_expense_id;
  end if;

  if v_sum <> v_amount then
    raise exception 'Las partes suman % centavos y el gasto es de % (gasto %).',
      v_sum, v_amount, v_expense_id;
  end if;

  return null;
end;
$$;

create constraint trigger trg_expense_shares_sum
  after insert or update or delete on public.expense_shares
  deferrable initially deferred
  for each row execute function public.check_expense_shares_sum();

create or replace function public.check_expense_amount_matches_shares()
returns trigger
language plpgsql
as $$
declare
  v_sum   bigint;
  v_count int;
begin
  if new.deleted_at is not null then
    return null;
  end if;

  select coalesce(sum(share_cents), 0), count(*)
    into v_sum, v_count
    from public.expense_shares where expense_id = new.id;

  if v_count = 0 then
    raise exception 'El gasto % no tiene participantes.', new.id;
  end if;

  if v_sum <> new.amount_cents then
    raise exception 'Las partes suman % centavos y el gasto es de % (gasto %).',
      v_sum, new.amount_cents, new.id;
  end if;

  return null;
end;
$$;

create constraint trigger trg_expense_amount_matches_shares
  after insert or update of amount_cents on public.expenses
  deferrable initially deferred
  for each row execute function public.check_expense_amount_matches_shares();

-- ---------------------------------------------------------------------
-- Pagos de saldo ("ya te pague")
-- ---------------------------------------------------------------------
create table public.settlements (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups(id) on delete cascade,
  from_user    uuid not null references public.profiles(id),
  to_user      uuid not null references public.profiles(id),
  amount_cents bigint not null check (amount_cents > 0),
  currency     text not null check (currency ~ '^[A-Z]{3}$'),
  method       text check (method is null or length(method) <= 40),
  settled_at   date not null default current_date,
  note         text check (note is null or length(note) <= 200),
  client_key   uuid not null,
  created_by   uuid not null references public.profiles(id),
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  unique (group_id, client_key),
  check (from_user <> to_user)
);

create index on public.settlements (group_id, settled_at desc);

-- ---------------------------------------------------------------------
-- Historial: quien toco que. Evita el "yo no borre ese gasto".
-- ---------------------------------------------------------------------
create table public.expense_audit (
  id         bigserial primary key,
  expense_id uuid not null,
  group_id   uuid not null,
  action     text not null check (action in ('created','updated','deleted','restored')),
  actor_id   uuid,
  before     jsonb,
  after      jsonb,
  at         timestamptz not null default now()
);

create index on public.expense_audit (group_id, at desc);
create index on public.expense_audit (expense_id);

create or replace function public.log_expense_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'created';
  elsif old.deleted_at is null and new.deleted_at is not null then
    v_action := 'deleted';
  elsif old.deleted_at is not null and new.deleted_at is null then
    v_action := 'restored';
  else
    v_action := 'updated';
  end if;

  insert into public.expense_audit (expense_id, group_id, action, actor_id, before, after)
  values (
    new.id,
    new.group_id,
    v_action,
    auth.uid(),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    to_jsonb(new)
  );
  return null;
end;
$$;

create trigger trg_log_expense_change
  after insert or update on public.expenses
  for each row execute function public.log_expense_change();

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_expenses_touch
  before update on public.expenses
  for each row execute function public.touch_updated_at();

-- =====================================================================
-- Row Level Security
--
-- Sin pertenecer al grupo no se ve nada. Esto se cumple aunque alguien
-- tenga la anon key publica y hable directo con la API.
-- =====================================================================

-- security definer para que el chequeo de membresia no dispare la RLS de
-- group_members y entre en recursion infinita.
create or replace function public.is_group_member(gid uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid()
  );
$$;

create or replace function public.shares_group_with(other uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.group_members mine
    join public.group_members theirs on theirs.group_id = mine.group_id
    where mine.user_id = auth.uid() and theirs.user_id = other
  );
$$;

alter table public.profiles        enable row level security;
alter table public.groups          enable row level security;
alter table public.group_members   enable row level security;
alter table public.group_invites   enable row level security;
alter table public.categories      enable row level security;
alter table public.buckets         enable row level security;
alter table public.recurring_rules enable row level security;
alter table public.expenses        enable row level security;
alter table public.expense_shares  enable row level security;
alter table public.settlements     enable row level security;
alter table public.expense_audit   enable row level security;

-- Perfiles: el propio, y el de quienes comparten grupo conmigo.
create policy profiles_select on public.profiles for select
  using (id = auth.uid() or public.shares_group_with(id));
create policy profiles_update on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

-- Grupos
create policy groups_select on public.groups for select
  using (public.is_group_member(id));
create policy groups_insert on public.groups for insert
  with check (created_by = auth.uid());
create policy groups_update on public.groups for update
  using (public.is_group_member(id)) with check (public.is_group_member(id));

-- Membresias: veo las de mis grupos. Alta y baja pasan por RPC.
create policy group_members_select on public.group_members for select
  using (user_id = auth.uid() or public.is_group_member(group_id));
create policy group_members_update on public.group_members for update
  using (public.is_group_member(group_id)) with check (public.is_group_member(group_id));
create policy group_members_delete on public.group_members for delete
  using (user_id = auth.uid());

-- Invitaciones: las crea y las ve un miembro. Canjearlas es via RPC.
create policy group_invites_select on public.group_invites for select
  using (public.is_group_member(group_id));
create policy group_invites_insert on public.group_invites for insert
  with check (public.is_group_member(group_id) and created_by = auth.uid());
create policy group_invites_delete on public.group_invites for delete
  using (public.is_group_member(group_id));

-- Categorias, secciones y reglas recurrentes: acceso completo para miembros.
create policy categories_all on public.categories for all
  using (public.is_group_member(group_id)) with check (public.is_group_member(group_id));

create policy buckets_all on public.buckets for all
  using (public.is_group_member(group_id)) with check (public.is_group_member(group_id));

create policy recurring_all on public.recurring_rules for all
  using (public.is_group_member(group_id)) with check (public.is_group_member(group_id));

-- Gastos
create policy expenses_all on public.expenses for all
  using (public.is_group_member(group_id)) with check (public.is_group_member(group_id));

create policy expense_shares_all on public.expense_shares for all
  using (exists (
    select 1 from public.expenses e
    where e.id = expense_id and public.is_group_member(e.group_id)
  ))
  with check (exists (
    select 1 from public.expenses e
    where e.id = expense_id and public.is_group_member(e.group_id)
  ));

-- Pagos de saldo
create policy settlements_all on public.settlements for all
  using (public.is_group_member(group_id)) with check (public.is_group_member(group_id));

-- Historial: solo lectura, ni siquiera el autor puede reescribirlo.
create policy expense_audit_select on public.expense_audit for select
  using (public.is_group_member(group_id));

-- =====================================================================
-- Realtime
-- =====================================================================
alter publication supabase_realtime add table public.expenses;
alter publication supabase_realtime add table public.expense_shares;
alter publication supabase_realtime add table public.settlements;
alter publication supabase_realtime add table public.categories;
alter publication supabase_realtime add table public.buckets;
alter publication supabase_realtime add table public.recurring_rules;
alter publication supabase_realtime add table public.group_members;
