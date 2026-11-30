-- =====================================================================
-- Cuenta Nuestra - el recordatorio diario
--
-- "¿Anotaste lo de hoy?" a la hora que elijas, con la app cerrada.
--
-- Nace del problema original: anotar el super dos dias despues, o no
-- anotarlo. La app ya avisaba dentro de la pantalla,
-- pero ese aviso solo lo ve quien abre la app, que es justamente el que no
-- necesita que le recuerden.
--
-- LA REGLA QUE LO HACE UTIL EN VEZ DE MOLESTO: si hoy ya anotaste algo, no te
-- llega nada. Un recordatorio que suena todos los días a la misma hora, hayas
-- anotado o no, se apaga a la semana. Este solo aparece cuando de verdad falta.
--
-- Este archivo se puede volver a correr entero.
-- =====================================================================

-- ---------------------------------------------------------------------
-- A que hora, y en que huso
--
-- La hora es un entero y no un `time` a proposito: el cron corre una vez por
-- hora en punto, asi que los minutos no cambiarian nada y en cambio traen el
-- problema de la ventana que cruza la medianoche. Comparar horas enteras es
-- trivialmente correcto.
--
-- El huso se guarda porque la app no puede asumir Buenos Aires. Lo manda el
-- navegador, que lo sabe.
-- ---------------------------------------------------------------------
create table if not exists public.reminder_prefs (
  user_id          uuid primary key references public.profiles(id) on delete cascade,
  enabled          boolean not null default true,
  remind_hour      int not null default 21 check (remind_hour between 0 and 23),
  timezone         text not null default 'America/Argentina/Buenos_Aires',
  -- Para no mandar dos veces el mismo dia si el cron corre de mas.
  last_reminded_on date,
  updated_at       timestamptz not null default now()
);

alter table public.reminder_prefs enable row level security;

drop policy if exists reminder_prefs_own on public.reminder_prefs;
create policy reminder_prefs_own on public.reminder_prefs for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- A quien hay que recordarle AHORA
--
-- Se llama "claim" y no "get" porque marca mientras devuelve: el UPDATE ...
-- RETURNING es atomico, asi que dos corridas del cron pisandose no pueden
-- reclamar a la misma persona dos veces. Si fuera un SELECT y despues un
-- UPDATE, entre las dos consultas cabe un segundo aviso.
--
-- Devuelve vacio -y entonces no suena nada- cuando:
--
--   * ya anoto algo hoy         -> no hay nada que recordar
--   * ya se le aviso hoy        -> uno por dia
--   * no es su hora
--   * no tiene ningun aparato suscrito
--
-- Los gastos personales NO cuentan como "ya anotaste": anotar tu cafe no dice
-- nada sobre si el super de los dos quedo anotado, que es lo unico que este
-- recordatorio vigila. Es el mismo criterio que usa daysSinceLastEntryBy en el
-- cliente.
--
-- Los recurrentes tampoco: se cargan solos y taparian el olvido justo el dia
-- que hay que avisar.
-- ---------------------------------------------------------------------
create or replace function public.claim_reminder_targets()
returns table (target_user uuid)
language sql
volatile
security definer
set search_path = public
as $$
  update public.reminder_prefs p
     set last_reminded_on = (now() at time zone p.timezone)::date,
         updated_at = now()
   where p.enabled
     and extract(hour from (now() at time zone p.timezone)) = p.remind_hour
     and (p.last_reminded_on is null or p.last_reminded_on < (now() at time zone p.timezone)::date)
     and exists (
       select 1 from public.push_subscriptions s where s.user_id = p.user_id
     )
     and not exists (
       select 1
         from public.expenses e
        where e.created_by = p.user_id
          and e.deleted_at is null
          and e.kind <> 'personal'
          and e.source <> 'recurring'
          and (e.created_at at time zone p.timezone)::date = (now() at time zone p.timezone)::date
     )
  returning p.user_id;
$$;

comment on function public.claim_reminder_targets() is
  'A quien recordarle ahora. Marca mientras devuelve, asi que no puede avisar dos veces el mismo dia.';

revoke all on function public.claim_reminder_targets() from public;
grant execute on function public.claim_reminder_targets() to service_role;
