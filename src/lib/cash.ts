import type { Cents } from './money'
import { monthKey, monthRange } from './stats'
import type { DateOnly, Expense, Income, Salary, Settlement, UUID } from './types'

/**
 * Tu cuenta: lo que entra, lo que sale y lo que queda.
 *
 * Es la tercera pregunta de la app, y es distinta de las otras dos.
 *
 *   "cuanto nos debemos"  -> balance.ts
 *   "en que se va la plata" -> stats.ts, y ahi un super a medias vale tu mitad
 *   "cuanto me queda"     -> esto, y ahi ese mismo super vale ENTERO
 *
 * Si pagas un super de $50.000 a medias, te costo $25.000 pero de tu cuenta
 * salieron $50.000. Hasta que el otro salde, esos $25.000 no los tenes. Mezclar
 * los dos numeros es exactamente el error que hace creer que hay plata que no
 * hay.
 *
 * ES POR MES CALENDARIO Y NO ARRASTRA SALDO. "Te queda" quiere decir "de lo que
 * entro este mes", no "cuanto tenes en el banco". La app no ve tu cuenta
 * bancaria: no sabe de la plata en efectivo, ni de lo que moves por fuera, y un
 * numero que dice ser tu saldo y no lo es seria peor que no tener numero.
 */

/** Todo se compara por mes: la vigencia de un sueldo es mensual, no diaria. */
function esDelMes(fecha: DateOnly, key: string): boolean {
  return monthKey(fecha) === key
}

/**
 * El sueldo vigente en ese mes: el de la fila mas reciente que ya haya
 * empezado. null cuando todavia no se cargo ninguno, que no es lo mismo que
 * cero: cero diria "ese mes no cobraste" y null dice "la app no sabe".
 */
export function salaryFor(salaries: Salary[], key: string, userId: UUID): Cents | null {
  const vigentes = salaries
    .filter((s) => s.user_id === userId && monthKey(s.starts_on) <= key)
    .sort((a, b) => b.starts_on.localeCompare(a.starts_on))
  return vigentes[0]?.amount_cents ?? null
}

/** El historial completo de una persona, del cambio mas nuevo al mas viejo. */
export function salaryHistory(salaries: Salary[], userId: UUID): Salary[] {
  return salaries.filter((s) => s.user_id === userId).sort((a, b) => b.starts_on.localeCompare(a.starts_on))
}

export function incomesIn(incomes: Income[], key: string, userId: UUID): Income[] {
  return incomes
    .filter((i) => !i.deleted_at && i.user_id === userId && esDelMes(i.received_on, key))
    .sort((a, b) => b.received_on.localeCompare(a.received_on))
}

/**
 * Lo que salio de tu bolsillo en el mes: TODO lo que pusiste vos, entero.
 *
 * No importa como se divide, ni si es personal, ni si es un prestamo: si la
 * plata la pusiste vos, salio de tu cuenta. Que despues te vuelva la mitad es
 * otra pregunta, y la contesta el balance.
 */
export function outOfPocket(expenses: Expense[], userId: UUID, key: string): Cents {
  const { from, to } = monthRange(key)
  let total = 0
  for (const e of expenses) {
    if (e.deleted_at) continue
    if (e.paid_by !== userId) continue
    if (e.spent_at < from || e.spent_at > to) continue
    total += Math.round(e.amount_cents * e.fx_rate)
  }
  return total
}

export interface CashFlow {
  /** Sueldo vigente del mes, o null si nunca se cargo uno. */
  salaryCents: Cents | null
  /** Ingresos sueltos del mes. */
  extraCents: Cents
  /** Lo que te transfirieron al saldar. Tambien es plata que entro. */
  settledInCents: Cents
  /** Todo lo que entro. */
  inCents: Cents

  /** Lo que pusiste en gastos, entero. */
  spentCents: Cents
  /** Lo que transferiste para saldar. Tambien es plata que salio. */
  settledOutCents: Cents
  /** Todo lo que salio. */
  outCents: Cents

  /**
   * inCents - outCents, o null si la app no sabe de nada que haya entrado este
   * mes. Sin ningun ingreso el numero no seria "te queda" sino "gastaste", que
   * ya esta arriba.
   */
  leftCents: Cents | null
}

export function monthCash(args: {
  userId: UUID
  monthKey: string
  expenses: Expense[]
  settlements: Settlement[]
  salaries: Salary[]
  incomes: Income[]
}): CashFlow {
  const { userId, monthKey: key, expenses, settlements, salaries, incomes } = args

  const salaryCents = salaryFor(salaries, key, userId)
  const extraCents = incomesIn(incomes, key, userId).reduce((a, i) => a + i.amount_cents, 0)

  let settledInCents = 0
  let settledOutCents = 0
  for (const s of settlements) {
    if (s.deleted_at) continue
    if (!esDelMes(s.settled_at, key)) continue
    // Saldar mueve plata de verdad: sale de una cuenta y entra en la otra.
    if (s.to_user === userId) settledInCents += s.amount_cents
    if (s.from_user === userId) settledOutCents += s.amount_cents
  }

  const spentCents = outOfPocket(expenses, userId, key)

  const inCents = (salaryCents ?? 0) + extraCents + settledInCents
  const outCents = spentCents + settledOutCents

  /**
   * Alcanza con que haya entrado algo, sueldo o no.
   *
   * Atarlo al sueldo dejaba afuera a cualquiera que facture en vez de cobrar
   * uno: por muchos ingresos que anotara, nunca veia el numero. Y peor, el
   * ingreso que acababa de cargar no aparecia en ningun lado.
   *
   * Lo que salda el otro no cuenta como ingreso: es plata que vuelve, no plata
   * que entro. Si fuera lo unico del mes, "te queda" mediria otra cosa.
   */
  const hayIngresos = salaryCents !== null || extraCents > 0

  return {
    salaryCents,
    extraCents,
    settledInCents,
    inCents,
    spentCents,
    settledOutCents,
    outCents,
    leftCents: hayIngresos ? inCents - outCents : null,
  }
}
