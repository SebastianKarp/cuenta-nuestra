import { describe, expect, it } from 'vitest'
import { claveDe, mergeMovimientos } from '../src/lib/movements'
import type { Expense, Settlement, UUID } from '../src/lib/types'

/**
 * Mezclar gastos y pagos en una sola lista.
 *
 * Nace de un caso real: los pagos de saldo solo se veían en Ajustes, así que
 * "Últimos movimientos" no podía explicar el saldo y parecía que la app
 * estuviera mal. No faltaba ningún gasto: faltaba el pago.
 */

const SEBA: UUID = 'aaaa1111-0000-0000-0000-000000000001'
const ELLA: UUID = 'bbbb2222-0000-0000-0000-000000000002'

let seq = 0
function gasto(spentAt: string, extra: Partial<Expense> = {}): Expense {
  seq += 1
  return {
    id: `exp-${seq}`,
    group_id: 'g1',
    bucket_id: null,
    category_id: null,
    description: 'Gasto',
    amount_cents: 1000,
    currency: 'ARS',
    fx_rate: 1,
    paid_by: SEBA,
    spent_at: spentAt,
    split_mode: 'equal',
    notes: null,
    source: 'app',
    kind: 'expense',
    receipt_path: null,
    recurring_id: null,
    client_key: `k-${seq}`,
    created_by: SEBA,
    created_at: `${spentAt}T10:00:00Z`,
    updated_at: `${spentAt}T10:00:00Z`,
    deleted_at: null,
    shares: [{ expense_id: `exp-${seq}`, user_id: SEBA, share_cents: 1000, weight: 1 }],
    ...extra,
  } as Expense
}

function pago(settledAt: string, extra: Partial<Settlement> = {}): Settlement {
  seq += 1
  return {
    id: `set-${seq}`,
    group_id: 'g1',
    from_user: ELLA,
    to_user: SEBA,
    amount_cents: 462_466_00,
    currency: 'ARS',
    method: 'Transferencia',
    settled_at: settledAt,
    note: null,
    client_key: `sk-${seq}`,
    created_by: ELLA,
    created_at: `${settledAt}T10:00:00Z`,
    deleted_at: null,
    ...extra,
  }
}

describe('mezclar gastos y pagos', () => {
  it('quedan ordenados del más nuevo al más viejo', () => {
    const m = mergeMovimientos([gasto('2026-10-29'), gasto('2026-11-01')], [pago('2026-10-27')])
    expect(m.map((x) => x.fecha)).toEqual(['2026-11-01', '2026-10-29', '2026-10-27'])
  })

  it('el mismo día, el pago va primero', () => {
    // Saldar es lo último que se hace en un día, después de anotar lo del día.
    const m = mergeMovimientos([gasto('2026-10-27')], [pago('2026-10-27')])
    expect(m.map((x) => x.tipo)).toEqual(['pago', 'gasto'])
  })

  it('los borrados no aparecen', () => {
    const m = mergeMovimientos(
      [gasto('2026-11-01', { deleted_at: '2026-11-02T00:00:00Z' })],
      [pago('2026-10-27', { deleted_at: '2026-10-28T00:00:00Z' })],
    )
    expect(m).toEqual([])
  })

  it('un gasto y un pago nunca comparten clave', () => {
    // Si chocaran, React mostraría una fila en lugar de otra.
    const m = mergeMovimientos([gasto('2026-11-01')], [pago('2026-11-01')])
    const claves = m.map(claveDe)
    expect(new Set(claves).size).toBe(2)
  })

  it('sin pagos se comporta como la lista de gastos de siempre', () => {
    const m = mergeMovimientos([gasto('2026-11-01'), gasto('2026-10-29')], [])
    expect(m.every((x) => x.tipo === 'gasto')).toBe(true)
    expect(m).toHaveLength(2)
  })

  it('no modifica las listas que recibe', () => {
    const gastos = [gasto('2026-10-01'), gasto('2026-11-01')]
    const orden = gastos.map((g) => g.id)
    mergeMovimientos(gastos, [])
    expect(gastos.map((g) => g.id)).toEqual(orden)
  })
})
