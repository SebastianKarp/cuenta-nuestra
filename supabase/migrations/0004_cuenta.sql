-- =====================================================================
-- Cuenta Nuestra - tu cuenta: sueldo, ingresos y lo que sale del bolsillo
--
-- La app sabia responder "cuanto le debe uno al otro" y "en que se nos va la
-- plata". Le faltaba la mas terrenal de las tres: CUANTO ME QUEDA.
--
-- Son dos numeros distintos y los dos importan:
--
--   te costo        tu parte de lo compartido + tus personales
--   salio de tu cuenta   todo lo que pusiste vos, entero, aunque despues
--                        te vuelva la mitad
--
-- Si pagas un super de $50.000 a medias, te costo $25.000 pero de tu cuenta
-- salieron $50.000. Hasta que el otro salde, esos $25.000 no los tenes.
--
-- El segundo numero ya se podia calcular con lo que habia. Lo que faltaba era
-- la plata que ENTRA, y eso es lo que agregan estas dos tablas.
--
-- Todo esto es privado de cada uno: el sueldo no es un dato de la pareja.
-- Ver la seccion de policies al final.
--
-- Este archivo se puede volver a correr entero.
-- =====================================================================

-- ---------------------------------------------------------------------
-- El sueldo, con vigencia
--
-- No es un numero que se pisa. Si en agosto te aumentan y reescribieras el
-- valor, la app recalcularia marzo con el sueldo nuevo y te diria que ese mes
-- te sobro plata que nunca existio. Es el mismo error que guardar el balance
-- en vez de derivarlo, y la misma razon por la que cada gasto se queda con el
-- tipo de cambio del dia en que fue.
--
-- Entonces: cada cambio es una fila con su fecha de inicio, y el sueldo de un
-- mes es el de la fila vigente mas reciente. Cambiar el sueldo agrega; corregir
-- un error edita la fila de ese periodo.
-- ---------------------------------------------------------------------
create table if not exists public.salaries (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  -- Cero es un valor valido: un periodo sin ingresos fijos es informacion.
  amount_cents bigint not null check (amount_cents >= 0),
  currency     text not null check (currency ~ '^[A-Z]{3}$'),
  -- Siempre dia 1: la vigencia es por mes, no por dia. Un aumento del 15 de
  -- agosto se carga como "desde agosto" y se acabo la ambiguedad de si ese mes
  -- cuenta con el sueldo viejo o el nuevo.
  starts_on    date not null check (extract(day from starts_on) = 1),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (group_id, user_id, starts_on)
);

create index if not exists salaries_user_idx on public.salaries (user_id, starts_on desc);

-- ---------------------------------------------------------------------
-- Ingresos sueltos: un freelance, el aguinaldo, una devolucion
-- ---------------------------------------------------------------------
create table if not exists public.incomes (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  description  text not null check (length(trim(description)) between 1 and 120),
  amount_cents bigint not null check (amount_cents > 0),
  currency     text not null check (currency ~ '^[A-Z]{3}$'),
  received_on  date not null,
  -- Misma proteccion que los gastos: si se reintenta el envio por mala señal,
  -- el ingreso no entra dos veces.
  client_key   uuid not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  unique (group_id, client_key)
);

create index if not exists incomes_user_idx on public.incomes (user_id, received_on desc);

-- ---------------------------------------------------------------------
-- Privado, de verdad
--
-- La condicion es mas simple que la de los gastos personales porque no hay
-- nada que compartir: una fila de estas es de una sola persona y punto. El
-- otro no la recibe ni consultando la API a mano, ni por el canal de tiempo
-- real, ni en su CSV.
--
-- `is_group_member` en el WITH CHECK evita cargarle un sueldo a un grupo del
-- que uno no forma parte; el `user_id = auth.uid()` es el que hace el trabajo.
-- ---------------------------------------------------------------------
alter table public.salaries enable row level security;
alter table public.incomes  enable row level security;

drop policy if exists salaries_own on public.salaries;
create policy salaries_own on public.salaries for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_group_member(group_id));

drop policy if exists incomes_own on public.incomes;
create policy incomes_own on public.incomes for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_group_member(group_id));

-- ---------------------------------------------------------------------
-- Realtime: para el que tiene la app abierta en el celular y en la compu.
-- La RLS se aplica igual por suscriptor, asi que el otro no recibe nada.
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'salaries'
  ) then
    alter publication supabase_realtime add table public.salaries;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'incomes'
  ) then
    alter publication supabase_realtime add table public.incomes;
  end if;
end $$;
