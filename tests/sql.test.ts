import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { baseDePrueba, type BaseDePrueba } from './helpers/pg'

/**
 * Las migraciones, corriendo en un Postgres de verdad.
 *
 * Los tests de arriba (personal.test.ts, balance.test.ts) prueban el cliente:
 * qué muestra la app con los datos que le llegan. Estos prueban lo otro, que es
 * lo que hace que la promesa valga: QUÉ DATOS LE LLEGAN. Si la policy está mal,
 * el cliente puede estar perfecto y la app seguir mostrándole a uno los gastos
 * del otro.
 *
 * Nacieron después de mandar a producción un trigger con `min(uuid)`, que
 * Postgres no tiene, y romper todos los gastos personales. Nada de eso se veía
 * desde JavaScript.
 */

let b: BaseDePrueba
let seba: string
let ana: string
let grupo: string
let categoria: string

/** Cada gasto necesita su clave de idempotencia; que sean únicas y estables. */
let n = 0
const clave = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`

async function crearGasto(
  como: string,
  args: {
    descripcion: string
    monto: number
    pagaPor?: string
    partes: { user_id: string; share_cents: number; weight: number }[]
    kind?: 'expense' | 'loan' | 'personal'
  },
): Promise<string> {
  return b.como(como, async () => {
    const r = await b.db.query<{ id: string }>(
      `select public.api_create_expense(
         p_group_id     => $1,
         p_description  => $2,
         p_amount_cents => $3,
         p_currency     => 'ARS',
         p_paid_by      => $4,
         p_spent_at     => current_date,
         p_split_mode   => 'percent',
         p_shares       => $5::jsonb,
         p_client_key   => $6,
         p_category_id  => $7,
         p_kind         => $8
       ) as id`,
      [
        grupo,
        args.descripcion,
        args.monto,
        args.pagaPor ?? como,
        JSON.stringify(args.partes),
        clave(),
        categoria,
        args.kind ?? 'expense',
      ],
    )
    return r.rows[0]!.id
  })
}

beforeAll(async () => {
  b = await baseDePrueba()
  seba = await b.nuevoUsuario('seba@ejemplo.com', 'Sebastián')
  ana = await b.nuevoUsuario('ana@ejemplo.com', 'Ana')

  grupo = await b.como(seba, async () => {
    const r = await b.db.query<{ id: string }>(`select public.api_create_group('Casa', 'ARS') as id`)
    return r.rows[0]!.id
  })

  const codigo = await b.como(seba, async () => {
    const r = await b.db.query<{ c: string }>(`select public.api_create_invite($1) as c`, [grupo])
    return r.rows[0]!.c
  })

  await b.como(ana, () => b.db.query(`select public.api_join_group($1)`, [codigo]))

  const cat = await b.db.query<{ id: string }>(
    `select id from public.categories where group_id = $1 and name = 'Otros'`,
    [grupo],
  )
  categoria = cat.rows[0]!.id
}, 60_000)

afterAll(async () => {
  await b?.cerrar()
})

describe('el grupo se arma', () => {
  it('los dos quedaron adentro', async () => {
    const r = await b.db.query<{ n: string }>(`select count(*) as n from public.group_members where group_id = $1`, [
      grupo,
    ])
    expect(Number(r.rows[0]!.n)).toBe(2)
  })

  it('un código ya usado no le sirve a un tercero', async () => {
    const codigo = await b.como(seba, async () => {
      const r = await b.db.query<{ c: string }>(`select public.api_create_invite($1) as c`, [grupo])
      return r.rows[0]!.c
    })
    await b.como(ana, () => b.db.query(`select public.api_join_group($1)`, [codigo]))

    const intruso = await b.nuevoUsuario('otro@ejemplo.com', 'Otro')
    await expect(
      b.como(intruso, () => b.db.query(`select public.api_join_group($1)`, [codigo])),
    ).rejects.toThrow(/ya fue usado/)
  })

  it('pero el mismo que lo usó puede reintentarlo', async () => {
    // A propósito: si se corta la señal justo al unirse, tocar "Unirme" de
    // nuevo tiene que entrar, no decir que el código se quemó.
    const codigo = await b.como(seba, async () => {
      const r = await b.db.query<{ c: string }>(`select public.api_create_invite($1) as c`, [grupo])
      return r.rows[0]!.c
    })
    const unirse = () =>
      b.como(ana, async () => {
        const r = await b.db.query<{ g: string }>(`select public.api_join_group($1) as g`, [codigo])
        return r.rows[0]!.g
      })
    expect(await unirse()).toBe(await unirse())
  })
})

describe('crear gastos', () => {
  it('uno compartido entra', async () => {
    const id = await crearGasto(seba, {
      descripcion: 'Súper',
      monto: 40_000_00,
      partes: [
        { user_id: seba, share_cents: 20_000_00, weight: 50 },
        { user_id: ana, share_cents: 20_000_00, weight: 50 },
      ],
    })
    expect(id).toBeTruthy()
  })

  it('uno personal entra', async () => {
    // Este es el test que faltaba. Con `min(user_id)` en el trigger, esta línea
    // fallaba con "function min(uuid) does not exist" y se llevaba puesta la
    // función entera de gastos personales.
    const id = await crearGasto(seba, {
      descripcion: 'Café',
      monto: 3_500_00,
      kind: 'personal',
      partes: [{ user_id: seba, share_cents: 3_500_00, weight: 100 }],
    })
    expect(id).toBeTruthy()
  })

  it('reintentar el mismo envío no duplica', async () => {
    const k = clave()
    const hacer = () =>
      b.como(seba, async () => {
        const r = await b.db.query<{ id: string }>(
          `select public.api_create_expense($1,'Doble',1000,'ARS',$2,current_date,'percent',$3::jsonb,$4) as id`,
          [grupo, seba, JSON.stringify([{ user_id: seba, share_cents: 1000, weight: 100 }]), k],
        )
        return r.rows[0]!.id
      })
    expect(await hacer()).toBe(await hacer())
  })

  it('un reparto que no cierra se rechaza', async () => {
    await expect(
      crearGasto(seba, {
        descripcion: 'Mal repartido',
        monto: 10_000,
        partes: [{ user_id: seba, share_cents: 9_999, weight: 100 }],
      }),
    ).rejects.toThrow(/Las partes suman/)
  })
})

describe('la forma de un gasto personal', () => {
  it('no puede ponerlo el otro', async () => {
    await expect(
      crearGasto(seba, {
        descripcion: 'Personal ajeno',
        monto: 5_000,
        pagaPor: ana,
        kind: 'personal',
        partes: [{ user_id: ana, share_cents: 5_000, weight: 100 }],
      }),
    ).rejects.toThrow()
  })

  it('no puede tener una parte del otro escondida adentro', async () => {
    // Si esto entrara, sería una fila que Ana no ve y que igual le descuenta
    // plata: invisible y con efecto. Es el peor de los dos mundos.
    await expect(
      crearGasto(seba, {
        descripcion: 'Personal con parte ajena',
        monto: 5_000,
        kind: 'personal',
        partes: [{ user_id: ana, share_cents: 5_000, weight: 100 }],
      }),
    ).rejects.toThrow(/100% de una sola persona/)
  })

  it('no puede repartirse entre los dos', async () => {
    await expect(
      crearGasto(seba, {
        descripcion: 'Personal a medias',
        monto: 10_000,
        kind: 'personal',
        partes: [
          { user_id: seba, share_cents: 5_000, weight: 50 },
          { user_id: ana, share_cents: 5_000, weight: 50 },
        ],
      }),
    ).rejects.toThrow(/100% de una sola persona/)
  })
})

describe('privacidad: qué le llega a cada uno', () => {
  let personalDeSeba: string
  let compartido: string

  beforeAll(async () => {
    personalDeSeba = await crearGasto(seba, {
      descripcion: 'Peluquería',
      monto: 22_000_00,
      kind: 'personal',
      partes: [{ user_id: seba, share_cents: 22_000_00, weight: 100 }],
    })
    compartido = await crearGasto(seba, {
      descripcion: 'Verdulería',
      monto: 6_000_00,
      partes: [
        { user_id: seba, share_cents: 3_000_00, weight: 50 },
        { user_id: ana, share_cents: 3_000_00, weight: 50 },
      ],
    })
  })

  async function veGasto(quien: string, id: string): Promise<boolean> {
    return b.como(quien, async () => {
      const r = await b.db.query<{ n: string }>(`select count(*) as n from public.expenses where id = $1`, [id])
      return Number(r.rows[0]!.n) > 0
    })
  }

  it('el dueño ve su gasto personal', async () => {
    expect(await veGasto(seba, personalDeSeba)).toBe(true)
  })

  it('el otro NO lo ve, ni consultando la tabla a mano', async () => {
    expect(await veGasto(ana, personalDeSeba)).toBe(false)
  })

  it('los dos ven el compartido', async () => {
    expect(await veGasto(seba, compartido)).toBe(true)
    expect(await veGasto(ana, compartido)).toBe(true)
  })

  it('el otro tampoco ve las partes del gasto personal', async () => {
    // Sin esto se podría reconstruir el monto exacto desde la tabla de al lado.
    const n = await b.como(ana, async () => {
      const r = await b.db.query<{ n: string }>(
        `select count(*) as n from public.expense_shares where expense_id = $1`,
        [personalDeSeba],
      )
      return Number(r.rows[0]!.n)
    })
    expect(n).toBe(0)
  })

  it('el otro tampoco lo ve en el historial', async () => {
    // expense_audit guarda una copia entera del gasto en `after`, descripción y
    // monto incluidos: la fuga por la puerta de al lado.
    const filas = await b.como(ana, async () => {
      const r = await b.db.query<{ n: string }>(
        `select count(*) as n from public.expense_audit where expense_id = $1`,
        [personalDeSeba],
      )
      return Number(r.rows[0]!.n)
    })
    expect(filas).toBe(0)

    const propias = await b.como(seba, async () => {
      const r = await b.db.query<{ n: string }>(
        `select count(*) as n from public.expense_audit where expense_id = $1`,
        [personalDeSeba],
      )
      return Number(r.rows[0]!.n)
    })
    expect(propias).toBeGreaterThan(0)
  })

  it('el historial del gasto compartido lo siguen viendo los dos', async () => {
    for (const quien of [seba, ana]) {
      const n = await b.como(quien, async () => {
        const r = await b.db.query<{ n: string }>(
          `select count(*) as n from public.expense_audit where expense_id = $1`,
          [compartido],
        )
        return Number(r.rows[0]!.n)
      })
      expect(n).toBeGreaterThan(0)
    }
  })

  it('el otro no puede editar ni borrar lo que no ve', async () => {
    await expect(
      b.como(ana, () => b.db.query(`select public.api_delete_expense($1)`, [personalDeSeba])),
    ).resolves.toBeTruthy()

    // Borrar "no falla", pero tampoco hace nada: la fila no existe para ella.
    const sigueVivo = await b.como(seba, async () => {
      const r = await b.db.query<{ n: string }>(
        `select count(*) as n from public.expenses where id = $1 and deleted_at is null`,
        [personalDeSeba],
      )
      return Number(r.rows[0]!.n)
    })
    expect(sigueVivo).toBe(1)
  })

  it('sin sesión no se ve absolutamente nada', async () => {
    const filas = await b.como('00000000-0000-0000-0000-000000000000', async () => {
      const r = await b.db.query<{ n: string }>(`select count(*) as n from public.expenses`)
      return Number(r.rows[0]!.n)
    })
    expect(filas).toBe(0)
  })
})

describe('tu cuenta es tuya', () => {
  beforeAll(async () => {
    await b.como(seba, () =>
      b.db.query(
        `insert into public.salaries (group_id, user_id, amount_cents, currency, starts_on)
         values ($1, $2, 200000000, 'ARS', date_trunc('month', current_date))`,
        [grupo, seba],
      ),
    )
    await b.como(seba, () =>
      b.db.query(
        `insert into public.incomes (group_id, user_id, description, amount_cents, currency, received_on, client_key)
         values ($1, $2, 'Freelance', 30000000, 'ARS', current_date, gen_random_uuid())`,
        [grupo, seba],
      ),
    )
  })

  async function filas(quien: string, tabla: string): Promise<number> {
    return b.como(quien, async () => {
      const r = await b.db.query<{ n: string }>(`select count(*) as n from public.${tabla}`)
      return Number(r.rows[0]!.n)
    })
  }

  it('el dueño ve su sueldo y sus ingresos', async () => {
    expect(await filas(seba, 'salaries')).toBe(1)
    expect(await filas(seba, 'incomes')).toBe(1)
  })

  it('el otro no ve nada, ni consultando la tabla a mano', async () => {
    // Un sueldo no es un dato de la pareja. La fila no sale del servidor.
    expect(await filas(ana, 'salaries')).toBe(0)
    expect(await filas(ana, 'incomes')).toBe(0)
  })

  it('nadie puede cargarle un sueldo al otro', async () => {
    await expect(
      b.como(ana, () =>
        b.db.query(
          `insert into public.salaries (group_id, user_id, amount_cents, currency, starts_on)
           values ($1, $2, 1, 'ARS', date_trunc('month', current_date))`,
          [grupo, seba],
        ),
      ),
    ).rejects.toThrow()
  })

  it('el sueldo siempre arranca el día 1: la vigencia es mensual', async () => {
    // El día se calcula desde el principio del mes, no desde hoy: con "hoy + 14"
    // el test se ponía en rojo solo los días en que esa suma caía justo un día 1.
    await expect(
      b.como(seba, () =>
        b.db.query(
          `insert into public.salaries (group_id, user_id, amount_cents, currency, starts_on)
           values ($1, $2, 1, 'ARS', date_trunc('month', current_date) + 14)`,
          [grupo, seba],
        ),
      ),
    ).rejects.toThrow()
  })

  it('un mismo mes no puede tener dos sueldos', async () => {
    // Es lo que hace que guardar el mismo mes CORRIJA en vez de duplicar.
    await expect(
      b.como(seba, () =>
        b.db.query(
          `insert into public.salaries (group_id, user_id, amount_cents, currency, starts_on)
           values ($1, $2, 999, 'ARS', date_trunc('month', current_date))`,
          [grupo, seba],
        ),
      ),
    ).rejects.toThrow(/duplicate key|unique/i)
  })
})

describe('a quién se le avisa de un gasto', () => {
  /**
   * La Edge Function que manda las notificaciones no decide nada: le pregunta a
   * esta función a quién avisarle. Todo lo que devuelve termina en la pantalla
   * de bloqueo de alguien, que es el peor lugar posible para una fuga — se lee
   * sin desbloquear el teléfono.
   */
  async function aviso(expenseId: string, actor: string) {
    const r = await b.db.query<{
      target_user: string
      actor_name: string
      description: string
      amount_cents: string
      share_cents: string
      group_name: string
    }>(`select * from public.push_payload_for_expense($1, $2)`, [expenseId, actor])
    return r.rows
  }

  it('el otro recibe el aviso, con su parte', async () => {
    const id = await crearGasto(seba, {
      descripcion: 'Verdulería',
      monto: 12_000_00,
      partes: [
        { user_id: seba, share_cents: 6_000_00, weight: 50 },
        { user_id: ana, share_cents: 6_000_00, weight: 50 },
      ],
    })

    const filas = await aviso(id, seba)
    expect(filas).toHaveLength(1)
    expect(filas[0]!.target_user).toBe(ana)
    expect(filas[0]!.actor_name).toBe('Sebastián')
    expect(filas[0]!.description).toBe('Verdulería')
    expect(Number(filas[0]!.amount_cents)).toBe(12_000_00)
    expect(Number(filas[0]!.share_cents)).toBe(6_000_00)
    expect(filas[0]!.group_name).toBe('Casa')
  })

  it('a vos no te avisa de lo que acabás de anotar', async () => {
    const id = await crearGasto(seba, {
      descripcion: 'Panadería',
      monto: 4_000_00,
      partes: [
        { user_id: seba, share_cents: 2_000_00, weight: 50 },
        { user_id: ana, share_cents: 2_000_00, weight: 50 },
      ],
    })
    expect((await aviso(id, seba)).map((f) => f.target_user)).toEqual([ana])
  })

  it('UN GASTO PERSONAL NO AVISA A NADIE', async () => {
    // Si esto se rompe, "Peluquería $22.000" aparece en la pantalla de bloqueo
    // del otro y toda la privacidad que construimos no sirvió de nada.
    const id = await crearGasto(seba, {
      descripcion: 'Peluquería',
      monto: 22_000_00,
      kind: 'personal',
      partes: [{ user_id: seba, share_cents: 22_000_00, weight: 100 }],
    })
    expect(await aviso(id, seba)).toEqual([])
  })

  it('un préstamo sí avisa: es un movimiento de los dos', async () => {
    const id = await crearGasto(seba, {
      descripcion: 'Préstamo',
      monto: 50_000_00,
      kind: 'loan',
      partes: [{ user_id: ana, share_cents: 50_000_00, weight: 100 }],
    })
    expect((await aviso(id, seba)).map((f) => f.target_user)).toEqual([ana])
  })

  it('nadie puede disparar un aviso a nombre de otro', async () => {
    const id = await crearGasto(seba, {
      descripcion: 'Kiosco',
      monto: 1_000_00,
      partes: [
        { user_id: seba, share_cents: 500_00, weight: 50 },
        { user_id: ana, share_cents: 500_00, weight: 50 },
      ],
    })
    // Ana pidiendo que se notifique un gasto que anotó Seba: nada.
    expect(await aviso(id, ana)).toEqual([])
  })

  it('un gasto borrado no avisa', async () => {
    const id = await crearGasto(seba, {
      descripcion: 'Se borra',
      monto: 3_000_00,
      partes: [
        { user_id: seba, share_cents: 1_500_00, weight: 50 },
        { user_id: ana, share_cents: 1_500_00, weight: 50 },
      ],
    })
    await b.como(seba, () => b.db.query(`select public.api_delete_expense($1)`, [id]))
    expect(await aviso(id, seba)).toEqual([])
  })

  it('un id inventado no avisa', async () => {
    expect(await aviso('00000000-0000-0000-0000-000000000000', seba)).toEqual([])
  })
})

describe('las suscripciones son de cada uno', () => {
  beforeAll(async () => {
    await b.como(seba, () =>
      b.db.query(
        `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
         values ($1, 'https://push.example/seba', 'k', 'a')`,
        [seba],
      ),
    )
  })

  it('el otro no ve la suscripción ajena', async () => {
    const n = await b.como(ana, async () => {
      const r = await b.db.query<{ n: string }>(`select count(*) as n from public.push_subscriptions`)
      return Number(r.rows[0]!.n)
    })
    expect(n).toBe(0)
  })

  it('nadie puede suscribir el teléfono de otro', async () => {
    await expect(
      b.como(ana, () =>
        b.db.query(
          `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
           values ($1, 'https://push.example/robado', 'k', 'a')`,
          [seba],
        ),
      ),
    ).rejects.toThrow()
  })

  it('resuscribir el mismo aparato no duplica', async () => {
    await expect(
      b.como(seba, () =>
        b.db.query(
          `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
           values ($1, 'https://push.example/seba', 'k2', 'a2')`,
          [seba],
        ),
      ),
    ).rejects.toThrow(/duplicate key|unique/i)
  })
})

describe('el recordatorio diario', () => {
  const TZ = 'America/Argentina/Buenos_Aires'
  let quien: string

  /** La hora local de ahora, que es la que hace que el recordatorio dispare. */
  async function horaLocal(): Promise<number> {
    const r = await b.db.query<{ h: number }>(
      `select extract(hour from (now() at time zone $1))::int as h`,
      [TZ],
    )
    return r.rows[0]!.h
  }

  async function prefs(opts: { hora?: number; enabled?: boolean } = {}) {
    const hora = opts.hora ?? (await horaLocal())
    await b.db.query(
      `insert into public.reminder_prefs (user_id, enabled, remind_hour, timezone, last_reminded_on)
       values ($1, $2, $3, $4, null)
       on conflict (user_id) do update
         set enabled = excluded.enabled,
             remind_hour = excluded.remind_hour,
             last_reminded_on = null`,
      [quien, opts.enabled ?? true, hora, TZ],
    )
  }

  async function reclamados(): Promise<string[]> {
    const r = await b.db.query<{ target_user: string }>(`select * from public.claim_reminder_targets()`)
    return r.rows.map((f) => f.target_user)
  }

  /**
   * Un gasto de hoy, insertado directo para poder elegir kind y source.
   *
   * Va todo en UNA sentencia: el gasto y sus partes tienen que nacer en la
   * misma transacción o el constraint diferido salta al cerrar con un gasto sin
   * participantes. Es la misma invariante que protege a la app de verdad.
   */
  async function gastoDeHoy(kind: string, source: string) {
    await b.db.query(
      `with nuevo as (
         insert into public.expenses
           (group_id, description, amount_cents, currency, paid_by, spent_at, split_mode,
            kind, source, client_key, created_by)
         values ($1, 'De hoy', 1000, 'ARS', $2, current_date, 'percent', $3, $4, gen_random_uuid(), $2)
         returning id
       )
       insert into public.expense_shares (expense_id, user_id, share_cents, weight)
       select id, $2, 1000, 100 from nuevo`,
      [grupo, quien, kind, source],
    )
  }

  beforeAll(async () => {
    quien = await b.nuevoUsuario('olvidadizo@ejemplo.com', 'Olvidadizo')
    await b.db.query(`insert into public.group_members (group_id, user_id, role) values ($1, $2, 'member')`, [
      grupo,
      quien,
    ])
    await b.db.query(
      `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
       values ($1, 'https://push.example/olvidadizo', 'k', 'a')`,
      [quien],
    )
  })

  afterEach(async () => {
    await b.db.query(`delete from public.expenses where created_by = $1`, [quien])
  })

  it('a esa hora, y sin haber anotado nada, suena', async () => {
    await prefs()
    expect(await reclamados()).toContain(quien)
  })

  it('no suena dos veces el mismo día', async () => {
    await prefs()
    expect(await reclamados()).toContain(quien)
    // La segunda corrida del cron ya lo encuentra marcado.
    expect(await reclamados()).not.toContain(quien)
  })

  it('si ya anotaste hoy, no suena', async () => {
    await prefs()
    await gastoDeHoy('expense', 'app')
    expect(await reclamados()).not.toContain(quien)
  })

  it('un gasto personal no cuenta como "ya anotaste"', async () => {
    // Anotar tu café no dice nada sobre si el súper de los dos quedó anotado,
    // que es lo único que este recordatorio vigila.
    await prefs()
    await gastoDeHoy('personal', 'app')
    expect(await reclamados()).toContain(quien)
  })

  it('un recurrente tampoco cuenta: se carga solo', async () => {
    await prefs()
    await gastoDeHoy('expense', 'recurring')
    expect(await reclamados()).toContain(quien)
  })

  it('a otra hora no suena', async () => {
    const otra = ((await horaLocal()) + 5) % 24
    await prefs({ hora: otra })
    expect(await reclamados()).not.toContain(quien)
  })

  it('apagado no suena', async () => {
    await prefs({ enabled: false })
    expect(await reclamados()).not.toContain(quien)
  })

  it('sin ningún teléfono suscrito no suena', async () => {
    // Mandarle un aviso a nadie sería marcarlo como avisado sin haber avisado.
    await prefs()
    await b.db.query(`delete from public.push_subscriptions where user_id = $1`, [quien])
    expect(await reclamados()).not.toContain(quien)

    await b.db.query(
      `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
       values ($1, 'https://push.example/olvidadizo', 'k', 'a')`,
      [quien],
    )
  })

  it('el otro no ve ni toca tus preferencias', async () => {
    const n = await b.como(ana, async () => {
      const r = await b.db.query<{ n: string }>(`select count(*) as n from public.reminder_prefs`)
      return Number(r.rows[0]!.n)
    })
    expect(n).toBe(0)
  })
})
