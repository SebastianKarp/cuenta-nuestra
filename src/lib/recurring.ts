import type { DateOnly, RecurringFrequency, RecurringRule } from './types'

/**
 * Los gastos recurrentes se generan en el cliente y no en la base, a proposito:
 * asi usan exactamente el mismo motor de reparto que un gasto cargado a mano.
 * Reimplementar el redondeo en PL/pgSQL seria tener dos algoritmos que tarde o
 * temprano dan numeros distintos para el mismo gasto.
 *
 * Que dos celulares generen la misma cuota a la vez no es problema: la clave
 * de idempotencia se deriva de (regla, fecha), asi que la segunda escritura
 * devuelve el gasto que ya existe en lugar de duplicarlo.
 */

export interface RecurrenceSpec {
  frequency: RecurringFrequency
  interval_count: number
  day_of_month: number | null
  day_of_week: number | null
}

interface YMD {
  y: number
  m: number // 1-12
  d: number
}

export function parseDate(iso: DateOnly): YMD {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) throw new Error(`Fecha inválida: ${iso}`)
  return { y, m, d }
}

export function formatDate({ y, m, d }: YMD): DateOnly {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function todayISO(): DateOnly {
  // Fecha local, no UTC: un gasto de las 22 h de un martes en Buenos Aires es del martes.
  const now = new Date()
  return formatDate({ y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() })
}

export function lastDayOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function addMonths({ y, m }: Pick<YMD, 'y' | 'm'>, count: number): { y: number; m: number } {
  const total = y * 12 + (m - 1) + count
  return { y: Math.floor(total / 12), m: (total % 12) + 1 }
}

function addDays(iso: DateOnly, days: number): DateOnly {
  const { y, m, d } = parseDate(iso)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return formatDate({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() })
}

export function dayOfWeek(iso: DateOnly): number {
  const { y, m, d } = parseDate(iso)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/** La ocurrencia siguiente a `from` (exclusiva). */
export function advance(from: DateOnly, spec: RecurrenceSpec): DateOnly {
  const interval = Math.max(1, spec.interval_count)
  const cur = parseDate(from)

  if (spec.frequency === 'weekly') {
    let next = addDays(from, interval * 7)
    if (spec.day_of_week !== null) {
      const delta = (spec.day_of_week - dayOfWeek(next) + 7) % 7
      next = addDays(next, delta)
    }
    return next
  }

  if (spec.frequency === 'monthly') {
    const { y, m } = addMonths(cur, interval)
    const day =
      spec.day_of_month === -1
        ? lastDayOfMonth(y, m)
        : Math.min(spec.day_of_month ?? cur.d, lastDayOfMonth(y, m))
    return formatDate({ y, m, d: day })
  }

  // yearly: el 29 de febrero cae al 28 en los años que no son bisiestos.
  const y = cur.y + interval
  return formatDate({ y, m: cur.m, d: Math.min(cur.d, lastDayOfMonth(y, cur.m)) })
}

/** Ancla la primera ocurrencia al dia acordado, sin adelantarse a starts_on. */
export function firstOccurrence(startsOn: DateOnly, spec: RecurrenceSpec): DateOnly {
  const cur = parseDate(startsOn)

  if (spec.frequency === 'monthly' && spec.day_of_month !== null) {
    const day = spec.day_of_month === -1 ? lastDayOfMonth(cur.y, cur.m) : Math.min(spec.day_of_month, lastDayOfMonth(cur.y, cur.m))
    const candidate = formatDate({ y: cur.y, m: cur.m, d: day })
    return candidate >= startsOn ? candidate : advance(candidate, spec)
  }

  if (spec.frequency === 'weekly' && spec.day_of_week !== null) {
    const delta = (spec.day_of_week - dayOfWeek(startsOn) + 7) % 7
    return addDays(startsOn, delta)
  }

  return startsOn
}

const MAX_CATCHUP = 60
const MAX_SEQUENCE = 600

/**
 * Que numero de ocurrencia es `target` dentro de la serie que arranca en `startsOn`.
 * La primera es 1. Devuelve null si esa fecha no cae en la serie.
 *
 * Se recorre la secuencia en vez de guardar un contador: un contador mutable se
 * desincroniza en cuanto una generacion falla a la mitad o dos celulares corren
 * al mismo tiempo, y despues no hay forma de saber cual era el valor correcto.
 * Contar es barato -son decenas de pasos- y siempre da lo mismo.
 */
export function occurrenceNumber(
  startsOn: DateOnly,
  spec: RecurrenceSpec,
  target: DateOnly,
): number | null {
  let cursor = firstOccurrence(startsOn, spec)

  for (let n = 1; n <= MAX_SEQUENCE; n++) {
    if (cursor === target) return n
    if (cursor > target) return null
    cursor = advance(cursor, spec)
  }
  return null
}

/** Fecha de la ultima cuota de una compra financiada. */
export function lastInstallmentDate(
  startsOn: DateOnly,
  spec: RecurrenceSpec,
  installments: number,
): DateOnly {
  let cursor = firstOccurrence(startsOn, spec)
  for (let n = 1; n < Math.min(installments, MAX_SEQUENCE); n++) {
    cursor = advance(cursor, spec)
  }
  return cursor
}

export interface InstallmentProgress {
  /** Numero de la cuota que viene. Puede ser mayor al total si ya termino. */
  next: number
  total: number
  /** Cuantas faltan, contando la que viene. Cero si ya se pagaron todas. */
  remaining: number
  finished: boolean
}

/** En que cuota va una compra financiada. null si la regla no es en cuotas. */
export function installmentProgress(
  rule: Pick<RecurringRule, 'starts_on' | 'next_run_on' | 'installments'> & RecurrenceSpec,
): InstallmentProgress | null {
  if (!rule.installments) return null

  const next = occurrenceNumber(rule.starts_on, rule, rule.next_run_on) ?? rule.installments + 1
  const remaining = Math.max(0, rule.installments - next + 1)
  return { next, total: rule.installments, remaining, finished: remaining === 0 }
}

/**
 * Las fechas pendientes de una regla hasta hoy inclusive.
 *
 * Devuelve varias si la app estuvo cerrada meses: cada cuota faltante se genera con
 * su fecha real, no todas con la de hoy. El tope evita que una regla mal cargada
 * (arrancando en 1990) genere miles de gastos.
 *
 * Con `installments`, la serie se corta sola al llegar a la ultima: pasado ese mes
 * la compra deja de sumar al balance sin que nadie tenga que acordarse de apagarla.
 */
export function pendingRuns(
  rule: Pick<RecurringRule, 'starts_on' | 'next_run_on' | 'ends_on' | 'is_active' | 'installments'> &
    RecurrenceSpec,
  today: DateOnly = todayISO(),
): DateOnly[] {
  if (!rule.is_active) return []

  const runs: DateOnly[] = []
  let cursor = rule.next_run_on

  while (cursor <= today && runs.length < MAX_CATCHUP) {
    if (rule.ends_on && cursor > rule.ends_on) break

    if (rule.installments) {
      const n = occurrenceNumber(rule.starts_on, rule, cursor)
      if (n === null || n > rule.installments) break
    }

    runs.push(cursor)
    cursor = advance(cursor, rule)
  }

  return runs
}

/** "Heladera" + cuota 3 de 6 -> "Heladera (3/6)". */
export function withInstallmentLabel(description: string, n: number, total: number): string {
  return `${description} (${n}/${total})`
}

/** Clave de idempotencia estable: la misma regla en la misma fecha da siempre lo mismo. */
export function recurringClientKey(ruleId: string, runDate: DateOnly): string {
  // UUID v5-ish deterministico sin dependencias: hash FNV-1a de 128 bits por bloques.
  const input = `${ruleId}|${runDate}`
  const blocks = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    for (let b = 0; b < 4; b++) {
      blocks[b] = ((blocks[b]! ^ (c + b * 7 + i)) >>> 0)
      blocks[b] = Math.imul(blocks[b]!, 0x01000193) >>> 0
    }
  }
  const hex = blocks.map((b) => b.toString(16).padStart(8, '0')).join('')
  // Marcamos version 4 y variante RFC 4122 para que sea un uuid valido para Postgres.
  const v = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${
    ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16)
  }${hex.slice(17, 20)}-${hex.slice(20, 32)}`
  return v
}

export function describeRecurrence(spec: RecurrenceSpec & { installments?: number | null }): string {
  if (spec.installments) {
    const cada =
      spec.frequency === 'monthly' && spec.interval_count === 1
        ? ''
        : spec.frequency === 'weekly'
          ? ' semanales'
          : spec.frequency === 'yearly'
            ? ' anuales'
            : ` cada ${spec.interval_count} meses`
    return `${spec.installments} cuotas${cada}`
  }

  const every = spec.interval_count > 1 ? `cada ${spec.interval_count} ` : ''
  if (spec.frequency === 'weekly') {
    const dias = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados']
    const dia = spec.day_of_week !== null ? ` los ${dias[spec.day_of_week]}` : ''
    return spec.interval_count > 1 ? `Cada ${spec.interval_count} semanas${dia}` : `Todas las semanas${dia}`
  }
  if (spec.frequency === 'monthly') {
    const dia =
      spec.day_of_month === -1
        ? ' el último día'
        : spec.day_of_month
          ? ` el ${spec.day_of_month}`
          : ''
    return spec.interval_count > 1 ? `Cada ${spec.interval_count} meses${dia}` : `Todos los meses${dia}`
  }
  return `${every}Todos los años`.replace('cada ', 'Cada ')
}
