import type { DateOnly, Expense, Settlement } from './types'

/**
 * Los movimientos de la cuenta: gastos y pagos de saldo, en una sola lista.
 *
 * Los pagos existían desde el primer día pero solo se veían en Ajustes. El
 * resultado fue el esperable: alguien mira "Últimos movimientos", suma las
 * filas a mano, le da otra cosa que el saldo, y concluye que la app está rota.
 * No faltaba ningún gasto — faltaba el pago de $150.000 que había puesto el
 * contador casi en cero.
 *
 * Un pago mueve lo que se deben igual que un gasto, así que pertenece a la
 * misma lista. Lo que NO es, es consumo: por eso viaja como un tipo distinto y
 * no como un `Expense`, y ninguna función que suma gastos lo va a contar por
 * accidente.
 */
export type Movimiento =
  | { tipo: 'gasto'; fecha: DateOnly; gasto: Expense }
  | { tipo: 'pago'; fecha: DateOnly; pago: Settlement }

/**
 * Mezcla gastos y pagos ordenados del más nuevo al más viejo.
 *
 * Con la misma fecha, el pago va PRIMERO: saldar es lo último que se hace en un
 * día, después de anotar lo del día. Verlo arriba del gasto que lo precedió
 * sería leer la historia al revés.
 */
export function mergeMovimientos(expenses: Expense[], settlements: Settlement[]): Movimiento[] {
  const movimientos: Movimiento[] = [
    ...expenses.filter((e) => !e.deleted_at).map((gasto) => ({ tipo: 'gasto' as const, fecha: gasto.spent_at, gasto })),
    ...settlements.filter((s) => !s.deleted_at).map((pago) => ({ tipo: 'pago' as const, fecha: pago.settled_at, pago })),
  ]

  return movimientos.sort((a, b) => {
    if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1
    if (a.tipo !== b.tipo) return a.tipo === 'pago' ? -1 : 1
    return 0
  })
}

/** La clave de React para una fila, sin que un gasto y un pago puedan chocar. */
export function claveDe(m: Movimiento): string {
  return m.tipo === 'gasto' ? `g:${m.gasto.id}` : `p:${m.pago.id}`
}
