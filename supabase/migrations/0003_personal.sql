-- =====================================================================
-- Cuenta Nuestra - gastos personales
--
-- Un tercer valor de `kind`. La app pasa de saber una sola cosa (la plata
-- compartida) a saber dos, y la segunda es privada: el cafe, la ropa, el
-- alfajor. Quien quiere anotar hasta el ultimo peso tiene que poder hacerlo
-- sin negociarlo con el otro, y al otro esa lista no le aporta nada.
--
-- "Privado" aca significa que la fila NO SALE DEL SERVIDOR, no que la pantalla
-- no la dibuje. El otro no la recibe ni consultando la API a mano, ni por el
-- canal de tiempo real, ni en el historial, ni en su CSV.
--
-- Y no se filtra por el total: un gasto personal es el 100% de quien lo anoto,
-- asi que aporta exactamente cero al balance compartido. No queda un numero
-- que delate que existio.
--
-- Este archivo se puede volver a correr entero.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. El valor nuevo
-- ---------------------------------------------------------------------
alter table public.expenses drop constraint if exists expenses_kind_check;
alter table public.expenses add constraint expenses_kind_check
  check (kind in ('expense', 'loan', 'personal'));

-- ---------------------------------------------------------------------
-- 2. Quien puede ver que
--
-- La regla vive en UNA funcion y no repetida en tres policies. Es exactamente
-- el tipo de condicion que se actualiza en un lado y se olvida en otro, y
-- olvidarsela en cualquiera de los tres lugares abre la puerta entera.
-- ---------------------------------------------------------------------
create or replace function public.can_see_expense(
  p_kind       text,
  p_group_id   uuid,
  p_created_by uuid
)
returns boolean
language sql
stable
set search_path = public
as $$
  select public.is_group_member(p_group_id)
     and (p_kind is distinct from 'personal' or p_created_by = auth.uid());
$$;

comment on function public.can_see_expense(text, uuid, uuid) is
  'Un gasto se ve si somos del grupo, y ademas, si es personal, si lo anotamos nosotros.';

drop policy if exists expenses_all on public.expenses;
create policy expenses_all on public.expenses for all
  using (public.can_see_expense(kind, group_id, created_by))
  -- Al escribir: un gasto personal es de quien lo anota y lo puso de su bolsillo.
  -- Sin esto se podria cargar uno "personal" a nombre del otro, invisible para
  -- el y capaz de mover el balance.
  with check (
    public.is_group_member(group_id)
    and (
      kind is distinct from 'personal'
      or (created_by = auth.uid() and paid_by = auth.uid())
    )
  );

-- Las partes siguen la suerte del gasto: si el gasto no se ve, sus partes tampoco.
drop policy if exists expense_shares_all on public.expense_shares;
create policy expense_shares_all on public.expense_shares for all
  using (exists (
    select 1 from public.expenses e
    where e.id = expense_id
      and public.can_see_expense(e.kind, e.group_id, e.created_by)
  ))
  with check (exists (
    select 1 from public.expenses e
    where e.id = expense_id
      and public.can_see_expense(e.kind, e.group_id, e.created_by)
  ));

-- El historial guarda una copia entera de cada gasto (descripcion y monto) en
-- `after`. Sin esta clausula el otro podria leer "Alfajor $1.200" desde el
-- historial aunque la fila del gasto este oculta: seria la misma fuga por la
-- puerta de al lado.
drop policy if exists expense_audit_select on public.expense_audit;
create policy expense_audit_select on public.expense_audit for select
  using (
    public.is_group_member(group_id)
    and exists (
      select 1 from public.expenses e
      where e.id = expense_audit.expense_id
        and public.can_see_expense(e.kind, e.group_id, e.created_by)
    )
  );

-- ---------------------------------------------------------------------
-- 3. La forma de un gasto personal
--
-- Exactamente una parte, del duenio, por el total. La suma ya la verifica
-- trg_expense_shares_sum; lo que se agrega aca es que no haya una parte del
-- otro escondida adentro de un gasto que el otro no puede ver.
--
-- Diferido como los demas: durante una edicion el reparto se borra y se vuelve
-- a insertar, y el estado intermedio no tiene por que ser valido. Lo que tiene
-- que ser valido es lo que queda al cerrar la transaccion.
-- ---------------------------------------------------------------------
create or replace function public.assert_personal_is_solo(p_expense_id uuid)
returns void
language plpgsql
as $$
declare
  v_kind    text;
  v_owner   uuid;
  v_paid    uuid;
  v_partes  int;
  v_del_due int;
begin
  select kind, created_by, paid_by
    into v_kind, v_owner, v_paid
    from public.expenses where id = p_expense_id;

  -- No es personal, o se borro en esta misma transaccion: nada que revisar.
  if v_kind is null or v_kind <> 'personal' then
    return;
  end if;

  if v_paid <> v_owner then
    raise exception 'Un gasto personal lo pone quien lo anota (gasto %).', p_expense_id;
  end if;

  -- Una sola parte, y que esa parte sea del duenio.
  --
  -- Se cuenta en vez de comparar el uuid contra un agregado: Postgres no tiene
  -- min() para uuid (min/max existen para numeros, texto y fechas, no para
  -- uuid), y escribirlo asi rompia todo gasto personal con
  -- "function min(uuid) does not exist". count() y count(...) filter devuelven
  -- bigint, que es lo unico que se compara aca.
  select count(*), count(*) filter (where user_id = v_owner)
    into v_partes, v_del_due
    from public.expense_shares where expense_id = p_expense_id;

  if v_partes <> 1 or v_del_due <> 1 then
    raise exception 'Un gasto personal es el 100%% de una sola persona (gasto %).', p_expense_id;
  end if;
end;
$$;

create or replace function public.check_personal_from_expense()
returns trigger language plpgsql as $$
begin
  perform public.assert_personal_is_solo(new.id);
  return null;
end;
$$;

create or replace function public.check_personal_from_share()
returns trigger language plpgsql as $$
begin
  perform public.assert_personal_is_solo(coalesce(new.expense_id, old.expense_id));
  return null;
end;
$$;

drop trigger if exists trg_expense_personal_solo on public.expenses;
create constraint trigger trg_expense_personal_solo
  after insert or update on public.expenses
  deferrable initially deferred
  for each row execute function public.check_personal_from_expense();

drop trigger if exists trg_shares_personal_solo on public.expense_shares;
create constraint trigger trg_shares_personal_solo
  after insert or update or delete on public.expense_shares
  deferrable initially deferred
  for each row execute function public.check_personal_from_share();
