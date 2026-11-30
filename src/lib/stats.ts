import type { Cents } from './money'
import { lastDayOfMonth, parseDate, todayISO } from './recurring'
import type { Category, DateOnly, Expense, ExpenseKind, UUID } from './types'

/** Todo lo que se agrega para estadisticas pasa por aca, en centavos y ya convertido. */
function amountInGroupCurrency(e: Expense): Cents {
  return Math.round(e.amount_cents * e.fx_rate)
}

function shareInGroupCurrency(e: Expense, shareCents: Cents): Cents {
  return Math.round(shareCents * e.fx_rate)
}

export function isLive(e: Expense): boolean {
  return !e.deleted_at
}

export function isLoan(e: Expense): boolean {
  return e.kind === 'loan'
}

export function isPersonal(e: Expense): boolean {
  return e.kind === 'personal'
}

/** Lo que pertenece a la cuenta de a dos: todo menos los personales. */
export function isShared(e: Expense): boolean {
  return e.kind !== 'personal'
}

/**
 * Lo que cuenta como consumo.
 *
 * Un prestamo entre los dos no es plata gastada: es plata que cambio de mano.
 * Sumarlo al total del mes o a una categoria diria que gastaron el doble, y
 * arruinaria justamente el grafico que sirve para decidir donde recortar.
 * Al balance si entra, y de eso se ocupa balance.ts.
 */
export function isSpending(e: Expense): boolean {
  return !e.deleted_at && e.kind !== 'loan'
}

/**
 * De quien es la plata que se esta mirando.
 *
 *   'shared'   la cuenta de a dos. Los gastos personales no existen aca.
 *   'personal' solo mis gastos personales: el cafe, la ropa.
 *   'mine'     todo lo que salio de mi bolsillo: mi parte de lo compartido mas
 *              mis personales. Responde "en que se me va la plata a mi", que no
 *              es la misma pregunta que "en que se nos va a los dos".
 */
export type Scope = 'shared' | 'personal' | 'mine'

export function monthKey(date: DateOnly): string {
  return date.slice(0, 7)
}

export function monthRange(key: string): { from: DateOnly; to: DateOnly } {
  const [y, m] = key.split('-').map(Number)
  const last = lastDayOfMonth(y!, m!)
  return { from: `${key}-01`, to: `${key}-${String(last).padStart(2, '0')}` }
}

export function currentMonthKey(): string {
  return monthKey(todayISO())
}

export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number)
  const total = y! * 12 + (m! - 1) + delta
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`
}

export interface DateFilter {
  from?: DateOnly
  to?: DateOnly
  bucketId?: UUID | null
  /** Por defecto los prestamos quedan afuera. La lista de movimientos los pide. */
  includeLoans?: boolean
  /**
   * Por defecto 'shared', y eso importa: un gasto personal queda afuera de toda
   * vista compartida sin que cada pantalla tenga que acordarse de excluirlo.
   * Para verlo hay que pedirlo.
   */
  scope?: Scope
  /** Obligatorio cuando scope no es 'shared'. */
  meId?: UUID
}

export function filterExpenses(expenses: Expense[], filter: DateFilter = {}): Expense[] {
  const scope = filter.scope ?? 'shared'
  return expenses.filter((e) => {
    if (!isLive(e)) return false
    if (!filter.includeLoans && isLoan(e)) return false
    // Sin meId un alcance personal no devuelve nada, en vez de devolver de mas:
    // un filtro de privacidad tiene que fallar hacia el vacio.
    if (scope === 'shared' && isPersonal(e)) return false
    if (scope === 'personal' && !(isPersonal(e) && e.created_by === filter.meId)) return false
    if (scope === 'mine' && isPersonal(e) && e.created_by !== filter.meId) return false
    if (filter.from && e.spent_at < filter.from) return false
    if (filter.to && e.spent_at > filter.to) return false
    if (filter.bucketId !== undefined && e.bucket_id !== filter.bucketId) return false
    return true
  })
}

/** Total consumido. Ignora prestamos aunque vengan en la lista. */
export function totalSpent(expenses: Expense[]): Cents {
  return expenses.filter(isSpending).reduce((acc, e) => acc + amountInGroupCurrency(e), 0)
}

/** Total prestado en el periodo, para poder aclararlo aparte cuando lo hay. */
export function totalLent(expenses: Expense[]): Cents {
  return expenses
    .filter((e) => isLive(e) && isLoan(e))
    .reduce((acc, e) => acc + amountInGroupCurrency(e), 0)
}

/**
 * Deja en cada gasto SOLO la parte que me toco, para poder pasarlo por las
 * mismas funciones de agregacion sin escribir una segunda version de cada una.
 *
 * Un gasto compartido de $40.000 al 50% se convierte en uno de $20.000 con una
 * sola parte; uno personal ya es entero mio y pasa intacto. Los gastos en los
 * que no me toca nada desaparecen.
 *
 * OJO: lo que devuelve NO es un gasto de verdad. `amount_cents` deja de ser lo
 * que costo la cosa y pasa a ser lo que me costo a mi, asi que guardar una de
 * estas filas seria reescribir el gasto de los dos. Es una proyeccion para
 * mirar, nunca para mandar de vuelta al servidor.
 */
export function toMyShare(expenses: Expense[], meId: UUID): Expense[] {
  return expenses.flatMap((e) => {
    const mine = e.shares.find((s) => s.user_id === meId)
    if (!mine || mine.share_cents === 0) return []
    if (mine.share_cents === e.amount_cents) return [e]
    return [{ ...e, amount_cents: mine.share_cents, shares: [mine] }]
  })
}

// -------------------------------------------------------------- por categoria

export interface CategorySlice {
  categoryId: UUID | null
  name: string
  emoji: string
  totalCents: Cents
  count: number
  /** Fraccion del total, 0..1. */
  share: number
}

export function byCategory(expenses: Expense[], categories: Category[]): CategorySlice[] {
  const index = new Map(categories.map((c) => [c.id, c]))
  const acc = new Map<string, { total: Cents; count: number }>()

  for (const e of expenses.filter(isSpending)) {
    const k = e.category_id ?? '__none__'
    const cur = acc.get(k) ?? { total: 0, count: 0 }
    cur.total += amountInGroupCurrency(e)
    cur.count += 1
    acc.set(k, cur)
  }

  const total = [...acc.values()].reduce((a, b) => a + b.total, 0)

  return [...acc.entries()]
    .map(([id, v]) => {
      const cat = id === '__none__' ? undefined : index.get(id)
      return {
        categoryId: id === '__none__' ? null : id,
        name: cat?.name ?? 'Sin categoría',
        emoji: cat?.emoji ?? '❔',
        totalCents: v.total,
        count: v.count,
        share: total > 0 ? v.total / total : 0,
      }
    })
    .sort((a, b) => b.totalCents - a.totalCents)
}

// ------------------------------------------------------------------ por mes

export interface MonthBucket {
  key: string
  label: string
  totalCents: Cents
  /** Lo que le toco a cada miembro (su parte, no lo que adelanto). */
  perMember: Record<UUID, Cents>
}

const MONTH_LABELS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

export function monthLabel(key: string): string {
  const [, m] = key.split('-').map(Number)
  return MONTH_LABELS[(m ?? 1) - 1] ?? key
}

/**
 * Los ultimos `count` meses hasta `endKey`, incluidos los meses sin gastos.
 * Saltearse un mes vacio deforma la serie: el eje deja de ser tiempo.
 */
export function byMonth(
  expenses: Expense[],
  memberIds: UUID[],
  count = 6,
  endKey = currentMonthKey(),
): MonthBucket[] {
  const keys: string[] = []
  for (let i = count - 1; i >= 0; i--) keys.push(shiftMonth(endKey, -i))

  const buckets = new Map<string, MonthBucket>(
    keys.map((k) => [
      k,
      {
        key: k,
        label: monthLabel(k),
        totalCents: 0,
        perMember: Object.fromEntries(memberIds.map((id) => [id, 0])) as Record<UUID, Cents>,
      },
    ]),
  )

  for (const e of expenses) {
    if (!isSpending(e)) continue
    const bucket = buckets.get(monthKey(e.spent_at))
    if (!bucket) continue
    bucket.totalCents += amountInGroupCurrency(e)
    for (const s of e.shares) {
      bucket.perMember[s.user_id] = (bucket.perMember[s.user_id] ?? 0) + shareInGroupCurrency(e, s.share_cents)
    }
  }

  return keys.map((k) => buckets.get(k)!)
}

// ------------------------------------------------------------------- varios

export interface MonthComparison {
  currentCents: Cents
  /**
   * Lo del mes anterior HASTA EL MISMO DIA, cuando el mes en curso todavia no
   * termino. Comparar contra el mes entero seria comparar dos dias contra
   * treinta y uno.
   */
  previousCents: Cents
  /** Variacion relativa; null cuando el mes anterior fue cero (dividir por cero no dice nada). */
  changeRatio: number | null
  /** true cuando la comparacion es parcial: "en lo que va del mes". */
  partial: boolean
}

/**
 * Lo gastado este mes contra lo gastado el mes pasado.
 *
 * MIENTRAS EL MES ESTA EN CURSO, SE COMPARA HASTA EL MISMO DIA. El 2 de
 * noviembre, comparar dos dias contra los treinta y uno de octubre daba
 * "bajo 96%" — un numero que iba a aparecer los primeros dias de todos los
 * meses, que no significaba nada y que ademas asustaba. Se vio en el uso real.
 *
 * Si el mes anterior tiene menos dias que hoy (hoy 31, el mes pasado tenia 30),
 * se toma el mes anterior entero: es lo mas parecido que existe.
 */
export function compareToPreviousMonth(
  expenses: Expense[],
  key = currentMonthKey(),
  today: DateOnly = todayISO(),
): MonthComparison {
  const cur = monthRange(key)
  const prev = monthRange(shiftMonth(key, -1))

  const enCurso = key === monthKey(today)
  const hasta = enCurso && today < cur.to ? today : cur.to

  const [py, pm] = prev.from.split('-').map(Number)
  const ultimoDelPrevio = lastDayOfMonth(py!, pm!)
  const diaDeCorte = Math.min(Number(hasta.slice(8, 10)), ultimoDelPrevio)
  const prevHasta = enCurso ? `${prev.from.slice(0, 7)}-${String(diaDeCorte).padStart(2, '0')}` : prev.to

  const currentCents = totalSpent(filterExpenses(expenses, { from: cur.from, to: hasta }))
  const previousCents = totalSpent(filterExpenses(expenses, { from: prev.from, to: prevHasta }))

  return {
    currentCents,
    previousCents,
    changeRatio: previousCents > 0 ? (currentCents - previousCents) / previousCents : null,
    partial: enCurso && prevHasta < prev.to,
  }
}

export function biggestExpenses(expenses: Expense[], limit = 5): Expense[] {
  return [...expenses]
    .filter(isSpending)
    .sort((a, b) => amountInGroupCurrency(b) - amountInGroupCurrency(a))
    .slice(0, limit)
}

// ------------------------------------------------------- posibles duplicados

function daysApart(a: DateOnly, b: DateOnly): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000
}

export interface DuplicateCandidate {
  amountCents: number
  spentAt: DateOnly
  kind: ExpenseKind
  fxRate?: number
  /** El gasto que se esta editando: no es duplicado de si mismo. */
  excludeId?: UUID
}

/**
 * Gastos que podrian ser el mismo que se esta por cargar.
 *
 * Aparece cuando salen juntos y uno paga mientras el otro anota: si despues el
 * que pago lo anota "por las dudas", el gasto entra dos veces y el balance dice
 * que uno puso el doble. La clave de idempotencia cubre los reintentos de red,
 * no a dos personas cargando lo mismo a proposito.
 *
 * El criterio es monto exacto y fecha cercana. La descripcion NO se compara a
 * proposito: el punto es justamente que cada uno lo escribe distinto ("cena" y
 * "cena afuera"), y exigir que coincida haria que el aviso no salte nunca.
 *
 * La ventana de un dia existe porque el que anota tarde usa la fecha de hoy sin
 * darse cuenta de que el gasto fue ayer.
 */
export function findPossibleDuplicates(
  expenses: Expense[],
  candidate: DuplicateCandidate,
  maxDayGap = 1,
): Expense[] {
  const amount = Math.round(candidate.amountCents * (candidate.fxRate ?? 1))
  if (amount <= 0) return []

  return expenses
    .filter((e) => {
      if (e.deleted_at) return false
      if (e.id === candidate.excludeId) return false
      // Un prestamo y un gasto del mismo monto no son el mismo movimiento.
      if (e.kind !== candidate.kind) return false
      if (Math.round(e.amount_cents * e.fx_rate) !== amount) return false
      return daysApart(e.spent_at, candidate.spentAt) <= maxDayGap
    })
    .sort((a, b) => daysApart(a.spent_at, candidate.spentAt) - daysApart(b.spent_at, candidate.spentAt))
    .slice(0, 3)
}

/**
 * Hace cuantos dias que esta persona no carga un gasto a mano.
 *
 * Mide cuando ANOTO, no la fecha del gasto: la pregunta es sobre el habito, no
 * sobre el consumo. Los gastos generados por una regla recurrente no cuentan,
 * porque se cargan solos y taparian el olvido justamente cuando hay que avisar.
 *
 * Los personales tampoco cuentan: anotar el cafe de uno no dice nada sobre si
 * el super de los dos quedo anotado, que es lo unico que este aviso vigila.
 *
 * Devuelve null si nunca cargo nada: ahi no hay nada que reprochar todavia.
 */
export function daysSinceLastEntryBy(
  expenses: Expense[],
  userId: UUID,
  today: DateOnly = todayISO(),
): number | null {
  let last: DateOnly | null = null

  for (const e of expenses) {
    if (e.deleted_at || e.source === 'recurring') continue
    if (isPersonal(e)) continue
    if (e.created_by !== userId) continue
    const day = e.created_at.slice(0, 10)
    if (!last || day > last) last = day
  }

  if (!last) return null

  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)
  return Math.max(0, Math.round(ms / 86_400_000))
}

/**
 * Promedio diario del mes en curso, contando solo los dias transcurridos.
 *
 * Acepta un filtro porque tiene que poder responder la misma pregunta sobre la
 * plata de los dos o sobre la de uno: sin esto volveria a aplicar el alcance
 * por defecto y tiraria los personales que el llamador acaba de seleccionar.
 */
export function dailyAverage(expenses: Expense[], key = currentMonthKey(), filter: DateFilter = {}): Cents {
  const range = monthRange(key)
  const today = todayISO()
  const upTo = today < range.to ? today : range.to
  const days = parseDate(upTo).d
  const total = totalSpent(filterExpenses(expenses, { ...filter, from: range.from, to: upTo }))
  return days > 0 ? Math.round(total / days) : 0
}
