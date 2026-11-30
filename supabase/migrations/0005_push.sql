-- =====================================================================
-- Cuenta Nuestra - avisos al celular
--
-- La notificacion del sistema: la que aparece arriba un segundo y despues
-- queda en la persiana, con la app cerrada. Se llama Web Push.
--
-- El navegador no puede mandarsela solo: hace falta un servidor con la clave
-- privada VAPID. Eso vive en una Edge Function (supabase/functions/
-- notificar-gasto). Lo que vive ACA es la decision de a quien se le avisa y
-- que dice, por dos razones:
--
--   1. La regla de privacidad ya esta escrita en SQL. Repetirla en TypeScript
--      seria una segunda copia que el dia que cambie una, no cambia la otra.
--   2. En SQL se puede probar (tests/sql.test.ts). La Edge Function corre en
--      Deno y no tenemos donde ejecutarla mas que en produccion.
--
-- Este archivo se puede volver a correr entero.
-- =====================================================================

-- ---------------------------------------------------------------------
-- A donde mandar el aviso
--
-- Una fila por dispositivo, no por persona: el celular y la compu son dos
-- suscripciones distintas. `endpoint` es la direccion que da el navegador y es
-- unica; volver a suscribirse en el mismo aparato reemplaza en vez de duplicar.
--
-- Apagar los avisos en un telefono es borrar su fila. No hace falta un
-- interruptor aparte: la suscripcion ES el interruptor.
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  endpoint     text not null unique,
  -- Las dos claves que el navegador entrega para cifrar el mensaje. Sin ellas
  -- el aviso no se puede armar; no sirven para nada mas.
  p256dh       text not null,
  auth         text not null,
  user_agent   text,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

-- Cada uno maneja las suyas y no ve las del otro. La Edge Function las lee con
-- la clave de servicio, que es el unico lugar donde eso corresponde.
drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Quien recibe el aviso, y que dice
--
-- Devuelve UNA FILA POR DESTINATARIO, o ninguna si no hay que avisar nada.
-- Los casos en que devuelve vacio son la parte importante:
--
--   * el gasto es personal   -> avisar filtraria por la pantalla de bloqueo
--                               todo lo que la policy protege. Es el peor lugar
--                               posible para una fuga: la ve cualquiera que
--                               agarre el telefono, sin desbloquearlo.
--   * lo anoto otro          -> uno solo puede disparar avisos de lo suyo
--   * el gasto no existe o esta borrado
--
-- No devuelve el texto armado sino las partes: el formato de plata en es-AR
-- ("$ 12.500") se arma con Intl en la funcion, que es donde vive el idioma.
-- ---------------------------------------------------------------------
create or replace function public.push_payload_for_expense(
  p_expense_id uuid,
  p_actor      uuid
)
returns table (
  target_user  uuid,
  actor_name   text,
  description  text,
  amount_cents bigint,
  currency     text,
  fx_rate      numeric,
  share_cents  bigint,
  group_name   text,
  -- Para que el texto no diga "te toca" en un prestamo, donde no significa nada.
  kind         text
)
language sql
security definer
stable
set search_path = public
as $$
  select
    m.user_id,
    coalesce(p.display_name, 'Alguien'),
    e.description,
    e.amount_cents,
    e.currency,
    e.fx_rate,
    coalesce(s.share_cents, 0),
    g.name,
    e.kind
  from public.expenses e
  join public.groups g        on g.id = e.group_id
  join public.group_members m on m.group_id = e.group_id
  join public.profiles p      on p.id = e.created_by
  left join public.expense_shares s
         on s.expense_id = e.id and s.user_id = m.user_id
  where e.id = p_expense_id
    and e.deleted_at is null
    -- Solo se avisa de lo propio: nadie dispara notificaciones a nombre de otro.
    and e.created_by = p_actor
    -- Un gasto personal no se anuncia. Nunca.
    and e.kind <> 'personal'
    -- A uno mismo no se le avisa de lo que acaba de anotar.
    and m.user_id <> p_actor;
$$;

comment on function public.push_payload_for_expense(uuid, uuid) is
  'A quien avisarle de un gasto y con que datos. Vacio si es personal, si lo anoto otro, o si no existe.';

revoke all on function public.push_payload_for_expense(uuid, uuid) from public;
grant execute on function public.push_payload_for_expense(uuid, uuid) to service_role;
