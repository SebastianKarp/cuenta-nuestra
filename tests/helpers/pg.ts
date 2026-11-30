import { PGlite } from '@electric-sql/pglite'
// Las migraciones entran como texto por el bundler y no leyendo el disco: son
// exactamente los archivos que se pegan en el SQL Editor de Supabase, sin una
// copia paralela que se pueda desincronizar.
import init from '../../supabase/migrations/0001_init.sql?raw'
import api from '../../supabase/migrations/0002_api.sql?raw'
import personal from '../../supabase/migrations/0003_personal.sql?raw'
import cuenta from '../../supabase/migrations/0004_cuenta.sql?raw'
import push from '../../supabase/migrations/0005_push.sql?raw'
import recordatorios from '../../supabase/migrations/0006_recordatorios.sql?raw'

/**
 * Un Postgres de verdad para probar las migraciones.
 *
 * Existe por un error concreto: el trigger de gastos personales usaba
 * `min(user_id)` sobre un uuid, Postgres no tiene min() para ese tipo, y todo
 * gasto personal fallaba con "function min(uuid) does not exist". El cliente
 * estaba probado de punta a punta; el SQL viajó sin ejecutarse una sola vez,
 * porque la única base era la de producción.
 *
 * PGlite es Postgres compilado a WebAssembly: corre en Node, arranca en un
 * segundo y no necesita Docker ni un servidor. Reproduce el error de arriba tal
 * cual, que es la prueba de que sirve para esto.
 *
 * Lo que NO es: un reemplazo de Supabase. Acá no hay PostgREST, ni realtime, ni
 * el motor de auth. Lo que sí hay —y es lo que importa— son las tablas, las
 * policies, los triggers y las funciones, corriendo con las mismas reglas.
 */

const MIGRACIONES: [string, string][] = [
  ['0001_init.sql', init],
  ['0002_api.sql', api],
  ['0003_personal.sql', personal],
  ['0004_cuenta.sql', cuenta],
  ['0005_push.sql', push],
  ['0006_recordatorios.sql', recordatorios],
]

/**
 * Lo que Supabase pone antes de que corra nuestra primera migración.
 *
 * Cada línea de acá es algo que en el proyecto real ya existe: el esquema
 * `auth`, los dos roles que usa PostgREST, y la publicación de realtime. Si
 * esta lista crece, conviene mirarla con desconfianza: cuanto más shim, menos
 * se parece la prueba a lo que corre de verdad.
 */
const SHIM = `
create schema if not exists auth;

create table auth.users (
  id                  uuid primary key default gen_random_uuid(),
  email               text,
  raw_user_meta_data  jsonb not null default '{}'::jsonb
);

-- En Supabase auth.uid() sale del JWT. Acá sale de una variable de sesión, que
-- es lo que deja escribir "y ahora Ana mira lo mismo" en un test.
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;

create role anon;
create role authenticated;
-- La Edge Function lee las suscripciones con este rol; en Supabase ya existe.
create role service_role;
create publication supabase_realtime;

-- Los dos roles tienen que poder llamar auth.uid(): es lo que hace toda policy
-- en cada consulta. En Supabase este permiso viene puesto de fábrica.
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
`

/**
 * Los permisos de tabla que en Supabase vienen del bootstrap del proyecto, no
 * de nuestras migraciones. Sin esto `authenticated` no puede ni mirar una
 * tabla y las policies nunca llegarían a evaluarse.
 */
const GRANTS = `
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
`

/**
 * pgcrypto no viene en PGlite. Tampoco hace falta: lo único que se usaba de esa
 * extensión era gen_random_bytes, que ya se reemplazó por gen_random_uuid()
 * (que es del núcleo desde Postgres 13). La línea se saltea en vez de borrarse
 * del archivo porque en Supabase la extensión sí está y no molesta.
 */
function prepararParaPglite(sql: string): string {
  return sql.replace(/create extension if not exists "pgcrypto";/g, '-- (pgcrypto: no aplica en PGlite)')
}

export interface BaseDePrueba {
  db: PGlite
  /** Corre algo haciéndose pasar por ese usuario, con RLS activa. */
  como<T>(uid: string, fn: () => Promise<T>): Promise<T>
  /** Crea un usuario de auth (y su perfil, vía trigger) y devuelve su id. */
  nuevoUsuario(email: string, nombre: string): Promise<string>
  cerrar(): Promise<void>
}

export async function baseDePrueba(): Promise<BaseDePrueba> {
  const db = await PGlite.create()
  await db.exec(SHIM)

  for (const [archivo, sql] of MIGRACIONES) {
    try {
      await db.exec(prepararParaPglite(sql))
    } catch (e) {
      throw new Error(`${archivo}: ${(e as Error).message}`)
    }
  }

  await db.exec(GRANTS)

  return {
    db,

    async como(uid, fn) {
      // El rol importa tanto como el uid: PGlite corre como superusuario, y un
      // superusuario se saltea la RLS entera. Sin este `set role` los tests de
      // privacidad pasarían siempre, midiendo nada.
      await db.exec(`set role authenticated; set test.uid = '${uid}';`)
      try {
        return await fn()
      } finally {
        await db.exec(`reset role; reset test.uid;`)
      }
    },

    async nuevoUsuario(email, nombre) {
      const r = await db.query<{ id: string }>(
        `insert into auth.users (email, raw_user_meta_data)
         values ($1, jsonb_build_object('display_name', $2::text))
         returning id`,
        [email, nombre],
      )
      return r.rows[0]!.id
    },

    async cerrar() {
      await db.close()
    },
  }
}
