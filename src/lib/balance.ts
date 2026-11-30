import type { Cents } from './money'
import type { Expense, Settlement, UUID } from './types'

/**
 * El balance NUNCA se guarda: se calcula sumando el libro completo de gastos y pagos.
 *
 * Un campo `balance` mutable en la base es la fuente garantizada de bugs irreparables:
 * basta una escritura fallida a la mitad para que el numero quede mal para siempre y sin
 * forma de saber cual era el correcto. Aca la unica verdad son los movimientos; el saldo
 * es una consecuencia y se puede recomputar desde cero en cualquier momento.
 *
 *   neto(i) = lo que i pago  -  lo que a i le tocaba  +  lo que i entrego para saldar
 *                                                     -  lo que i recibio al saldar
 *
 * Signo: neto positivo = le deben plata. Neto negativo = debe plata.
 * La suma de todos los netos da siempre exactamente cero.
 *
 * Los prestamos (kind = 'loan') entran aca como cualquier otro movimiento: son
 * el 100% de uno solo, y mover el balance es todo su proposito. Lo que si los
 * excluye son las funciones de consumo de mas abajo.
 *
 * Los gastos personales quedan afuera de todo lo que hay en este archivo. Por
 * como estan construidos su neto ya seria cero (los pone y los debe la misma
 * persona), asi que excluirlos no cambia ningun numero; lo que cambia es que
 * deja de depender de que esten bien construidos. El balance compartido tiene
 * que dar identico en los dos telefonos, y cada uno ve solo sus personales.
 */
function movesSharedBalance(e: Expense): boolean {
  return !e.deleted_at && e.kind !== 'personal'
}

export interface BalanceOptions {
  /** Solo cuenta los movimientos de esta seccion (vacaciones, etc). */
  bucketId?: UUID | null
  /** Rango de fechas inclusivo, en YYYY-MM-DD. */
  from?: string
  to?: string
  /** Si es false, ignora los pagos de saldo. Sirve para ver "cuanto se gasto" sin netear. */
  includeSettlements?: boolean
}

/** Convierte a la moneda del grupo. Los gastos en otra moneda guardan su fx_rate. */
function inGroupCurrency(amountCents: Cents, fxRate: number): Cents {
  return Math.round(amountCents * fxRate)
}

function withinRange(date: string, opts: BalanceOptions): boolean {
  if (opts.from && date < opts.from) return false
  if (opts.to && date > opts.to) return false
  return true
}

export function computeNetBalances(
  memberIds: UUID[],
  expenses: Expense[],
  settlements: Settlement[],
  options: BalanceOptions = {},
): Map<UUID, Cents> {
  const includeSettlements = options.includeSettlements !== false
  const net = new Map<UUID, Cents>(memberIds.map((id) => [id, 0]))

  const add = (userId: UUID, delta: Cents) => {
    // Un ex-miembro puede seguir apareciendo en gastos viejos: lo contamos igual,
    // si no el balance dejaria de cerrar en cero.
    net.set(userId, (net.get(userId) ?? 0) + delta)
  }

  for (const e of expenses) {
    if (!movesSharedBalance(e)) continue
    if (options.bucketId !== undefined && e.bucket_id !== options.bucketId) continue
    if (!withinRange(e.spent_at, options)) continue

    add(e.paid_by, inGroupCurrency(e.amount_cents, e.fx_rate))
    for (const s of e.shares) {
      add(s.user_id, -inGroupCurrency(s.share_cents, e.fx_rate))
    }
  }

  if (includeSettlements) {
    for (const s of settlements) {
      if (s.deleted_at) continue
      // Un pago de saldo no pertenece a ninguna seccion: cancela deuda global.
      if (options.bucketId) continue
      if (!withinRange(s.settled_at, options)) continue
      add(s.from_user, s.amount_cents)
      add(s.to_user, -s.amount_cents)
    }
  }

  return net
}

export interface Debt {
  from: UUID
  to: UUID
  amountCents: Cents
}

/**
 * Traduce los netos a la lista minima de transferencias que dejan todo en cero.
 * Con dos personas es una sola linea, pero el algoritmo es general por si algun dia
 * suman a un tercero (un roommate, un viaje con amigos).
 */
export function simplifyDebts(net: Map<UUID, Cents>): Debt[] {
  const creditors: { id: UUID; amount: Cents }[] = []
  const debtors: { id: UUID; amount: Cents }[] = []

  for (const [id, amount] of net) {
    if (amount > 0) creditors.push({ id, amount })
    else if (amount < 0) debtors.push({ id, amount: -amount })
  }

  // Orden estable para que el resultado no dependa del orden del Map.
  const byAmountDesc = (a: { id: UUID; amount: Cents }, b: { id: UUID; amount: Cents }) =>
    b.amount - a.amount || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  creditors.sort(byAmountDesc)
  debtors.sort(byAmountDesc)

  const debts: Debt[] = []
  let ci = 0
  let di = 0

  while (ci < creditors.length && di < debtors.length) {
    const c = creditors[ci]!
    const d = debtors[di]!
    const amount = Math.min(c.amount, d.amount)
    if (amount > 0) debts.push({ from: d.id, to: c.id, amountCents: amount })
    c.amount -= amount
    d.amount -= amount
    if (c.amount === 0) ci += 1
    if (d.amount === 0) di += 1
  }

  return debts
}

/**
 * La unica pregunta que la pantalla de inicio tiene que responder.
 * Para un grupo de dos, devuelve la frase entera ya resuelta.
 */
export interface BalanceSummary {
  /** Neto del usuario actual: positivo = le deben. */
  myNetCents: Cents
  /** La contraparte en un grupo de dos. null si son mas. */
  counterpartId: UUID | null
  debts: Debt[]
  isSettled: boolean
}

export function summarize(net: Map<UUID, Cents>, meId: UUID): BalanceSummary {
  const myNetCents = net.get(meId) ?? 0
  const others = [...net.keys()].filter((id) => id !== meId)
  const debts = simplifyDebts(net)
  return {
    myNetCents,
    counterpartId: others.length === 1 ? others[0]! : null,
    debts,
    isSettled: debts.length === 0,
  }
}

/**
 * Lo que efectivamente gasto cada uno (su parte), sin importar quien puso la plata.
 * Sin prestamos: prestarle plata al otro no es consumo propio.
 *
 * Sin personales tampoco, y ese es el caso importante: si entraran, este grafico
 * se veria distinto en cada telefono (cada uno sumaria los suyos y no los del
 * otro) y dejaria de ser una comparacion.
 */
export function spendingByMember(expenses: Expense[], options: BalanceOptions = {}): Map<UUID, Cents> {
  const out = new Map<UUID, Cents>()
  for (const e of expenses) {
    if (!movesSharedBalance(e) || e.kind === 'loan') continue
    if (options.bucketId !== undefined && e.bucket_id !== options.bucketId) continue
    if (!withinRange(e.spent_at, options)) continue
    for (const s of e.shares) {
      out.set(s.user_id, (out.get(s.user_id) ?? 0) + inGroupCurrency(s.share_cents, e.fx_rate))
    }
  }
  return out
}

/** Lo que cada uno adelanto de su bolsillo en gastos compartidos. Sin prestamos ni personales. */
export function paidByMember(expenses: Expense[], options: BalanceOptions = {}): Map<UUID, Cents> {
  const out = new Map<UUID, Cents>()
  for (const e of expenses) {
    if (!movesSharedBalance(e) || e.kind === 'loan') continue
    if (options.bucketId !== undefined && e.bucket_id !== options.bucketId) continue
    if (!withinRange(e.spent_at, options)) continue
    out.set(e.paid_by, (out.get(e.paid_by) ?? 0) + inGroupCurrency(e.amount_cents, e.fx_rate))
  }
  return out
}
