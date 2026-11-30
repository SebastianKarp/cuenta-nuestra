import { describe, expect, it } from 'vitest'
import { computeNetBalances, simplifyDebts, spendingByMember, summarize } from '../src/lib/balance'
import type { Expense, Settlement } from '../src/lib/types'

const SEBA = 'aaaa1111-0000-0000-0000-000000000001'
const ELLA = 'bbbb2222-0000-0000-0000-000000000002'
const MEMBERS = [SEBA, ELLA]

let seq = 0
function expense(partial: Partial<Expense> & Pick<Expense, 'amount_cents' | 'paid_by' | 'shares'>): Expense {
  seq += 1
  return {
    id: `exp-${seq}`,
    group_id: 'g1',
    bucket_id: null,
    category_id: null,
    description: 'Gasto',
    currency: 'ARS',
    fx_rate: 1,
    spent_at: '2026-09-01',
    split_mode: 'equal',
    notes: null,
    source: 'app',
    kind: 'expense',
    receipt_path: null,
    recurring_id: null,
    client_key: `key-${seq}`,
    created_by: partial.paid_by,
    created_at: '2026-09-01T10:00:00Z',
    updated_at: '2026-09-01T10:00:00Z',
    deleted_at: null,
    ...partial,
  } as Expense
}

function settlement(partial: Partial<Settlement> & Pick<Settlement, 'from_user' | 'to_user' | 'amount_cents'>): Settlement {
  seq += 1
  return {
    id: `set-${seq}`,
    group_id: 'g1',
    currency: 'ARS',
    method: 'transferencia',
    settled_at: '2026-09-30',
    note: null,
    client_key: `skey-${seq}`,
    created_by: partial.from_user,
    created_at: '2026-09-30T10:00:00Z',
    deleted_at: null,
    ...partial,
  } as Settlement
}

describe('computeNetBalances', () => {
  it('deja en cero un gasto que uno paga y se divide al medio', () => {
    const e = expense({
      amount_cents: 10_000,
      paid_by: SEBA,
      shares: [
        { expense_id: 'x', user_id: SEBA, share_cents: 5_000, weight: 1 },
        { expense_id: 'x', user_id: ELLA, share_cents: 5_000, weight: 1 },
      ],
    })
    const net = computeNetBalances(MEMBERS, [e], [])
    expect(net.get(SEBA)).toBe(5_000)
    expect(net.get(ELLA)).toBe(-5_000)
  })

  it('los netos siempre suman cero', () => {
    const expenses = [
      expense({
        amount_cents: 12_345,
        paid_by: SEBA,
        shares: [
          { expense_id: 'x', user_id: SEBA, share_cents: 7_407, weight: 60 },
          { expense_id: 'x', user_id: ELLA, share_cents: 4_938, weight: 40 },
        ],
      }),
      expense({
        amount_cents: 8_900,
        paid_by: ELLA,
        shares: [
          { expense_id: 'y', user_id: SEBA, share_cents: 4_450, weight: 1 },
          { expense_id: 'y', user_id: ELLA, share_cents: 4_450, weight: 1 },
        ],
      }),
    ]
    const net = computeNetBalances(MEMBERS, expenses, [settlement({ from_user: ELLA, to_user: SEBA, amount_cents: 2_957 })])
    expect([...net.values()].reduce((a, b) => a + b, 0)).toBe(0)
  })

  it('un pago de saldo cancela exactamente la deuda', () => {
    const e = expense({
      amount_cents: 10_000,
      paid_by: SEBA,
      shares: [
        { expense_id: 'x', user_id: SEBA, share_cents: 5_000, weight: 1 },
        { expense_id: 'x', user_id: ELLA, share_cents: 5_000, weight: 1 },
      ],
    })
    const net = computeNetBalances(MEMBERS, [e], [settlement({ from_user: ELLA, to_user: SEBA, amount_cents: 5_000 })])
    expect(net.get(SEBA)).toBe(0)
    expect(net.get(ELLA)).toBe(0)
    expect(summarize(net, SEBA).isSettled).toBe(true)
  })

  it('ignora gastos borrados', () => {
    const e = expense({
      amount_cents: 10_000,
      paid_by: SEBA,
      deleted_at: '2026-09-02T00:00:00Z',
      shares: [
        { expense_id: 'x', user_id: SEBA, share_cents: 5_000, weight: 1 },
        { expense_id: 'x', user_id: ELLA, share_cents: 5_000, weight: 1 },
      ],
    })
    const net = computeNetBalances(MEMBERS, [e], [])
    expect(net.get(SEBA)).toBe(0)
  })

  it('convierte a la moneda del grupo usando el fx del gasto', () => {
    // 100 reales a 250 ARS por real.
    const e = expense({
      amount_cents: 100_00,
      currency: 'BRL',
      fx_rate: 250,
      paid_by: SEBA,
      shares: [
        { expense_id: 'x', user_id: SEBA, share_cents: 50_00, weight: 1 },
        { expense_id: 'x', user_id: ELLA, share_cents: 50_00, weight: 1 },
      ],
    })
    const net = computeNetBalances(MEMBERS, [e], [])
    expect(net.get(ELLA)).toBe(-1_250_000)
  })

  it('filtra por seccion y no mezcla las vacaciones con el dia a dia', () => {
    const diario = expense({
      amount_cents: 10_000,
      paid_by: SEBA,
      shares: [
        { expense_id: 'x', user_id: SEBA, share_cents: 5_000, weight: 1 },
        { expense_id: 'x', user_id: ELLA, share_cents: 5_000, weight: 1 },
      ],
    })
    const viaje = expense({
      amount_cents: 40_000,
      paid_by: ELLA,
      bucket_id: 'brasil',
      shares: [
        { expense_id: 'y', user_id: SEBA, share_cents: 20_000, weight: 1 },
        { expense_id: 'y', user_id: ELLA, share_cents: 20_000, weight: 1 },
      ],
    })
    const net = computeNetBalances(MEMBERS, [diario, viaje], [], { bucketId: 'brasil' })
    expect(net.get(ELLA)).toBe(20_000)
    expect(net.get(SEBA)).toBe(-20_000)
  })

  it('respeta el rango de fechas', () => {
    const agosto = expense({
      amount_cents: 10_000,
      spent_at: '2026-08-15',
      paid_by: SEBA,
      shares: [
        { expense_id: 'x', user_id: SEBA, share_cents: 5_000, weight: 1 },
        { expense_id: 'x', user_id: ELLA, share_cents: 5_000, weight: 1 },
      ],
    })
    const net = computeNetBalances(MEMBERS, [agosto], [], { from: '2026-09-01', to: '2026-09-30' })
    expect(net.get(SEBA)).toBe(0)
  })
})

describe('prestamos: un gasto que es 100% de uno solo', () => {
  it('el que recibe la plata queda debiendo todo, y el resto se calcula igual', () => {
    // Seba paga la carniceria y va a medias.
    const carniceria = expense({
      description: 'Carniceria',
      amount_cents: 40_000_00,
      paid_by: SEBA,
      shares: [
        { expense_id: 'c', user_id: SEBA, share_cents: 20_000_00, weight: 1 },
        { expense_id: 'c', user_id: ELLA, share_cents: 20_000_00, weight: 1 },
      ],
    })

    // Ana le presta 50.000 a Seba: lo pone ella, pero es 100% de el.
    const prestamo = expense({
      description: 'Prestamo a Sebi',
      amount_cents: 50_000_00,
      paid_by: ELLA,
      kind: 'loan',
      split_mode: 'percent',
      shares: [
        { expense_id: 'p', user_id: SEBA, share_cents: 50_000_00, weight: 100 },
        { expense_id: 'p', user_id: ELLA, share_cents: 0, weight: 0 },
      ],
    })

    // Cada uno por separado da lo que uno espera.
    expect(computeNetBalances(MEMBERS, [carniceria], []).get(ELLA)).toBe(-20_000_00)
    expect(computeNetBalances(MEMBERS, [prestamo], []).get(SEBA)).toBe(-50_000_00)

    // Y juntos se netean: Seba queda debiendo 30.000.
    const net = computeNetBalances(MEMBERS, [carniceria, prestamo], [])
    expect(net.get(SEBA)).toBe(-30_000_00)
    expect(net.get(ELLA)).toBe(30_000_00)

    const debts = simplifyDebts(net)
    expect(debts).toEqual([{ from: SEBA, to: ELLA, amountCents: 30_000_00 }])
  })

  it('el 100/0 no contamina los gastos siguientes', () => {
    const prestamo = expense({
      amount_cents: 50_000_00,
      paid_by: ELLA,
      kind: 'loan',
      split_mode: 'percent',
      shares: [
        { expense_id: 'p', user_id: SEBA, share_cents: 50_000_00, weight: 100 },
        { expense_id: 'p', user_id: ELLA, share_cents: 0, weight: 0 },
      ],
    })
    const despues = expense({
      amount_cents: 10_000_00,
      paid_by: SEBA,
      shares: [
        { expense_id: 'd', user_id: SEBA, share_cents: 5_000_00, weight: 1 },
        { expense_id: 'd', user_id: ELLA, share_cents: 5_000_00, weight: 1 },
      ],
    })

    // El gasto siguiente sigue partido al medio: cada gasto guarda su propio reparto.
    const net = computeNetBalances(MEMBERS, [prestamo, despues], [])
    expect(net.get(SEBA)).toBe(-45_000_00)
  })

  it('saldar el prestamo lo deja en cero', () => {
    const prestamo = expense({
      amount_cents: 50_000_00,
      paid_by: ELLA,
      kind: 'loan',
      split_mode: 'percent',
      shares: [
        { expense_id: 'p', user_id: SEBA, share_cents: 50_000_00, weight: 100 },
        { expense_id: 'p', user_id: ELLA, share_cents: 0, weight: 0 },
      ],
    })
    const net = computeNetBalances(
      MEMBERS,
      [prestamo],
      [settlement({ from_user: SEBA, to_user: ELLA, amount_cents: 50_000_00 })],
    )
    expect(net.get(SEBA)).toBe(0)
    expect(net.get(ELLA)).toBe(0)
  })
})

describe('un gasto 100% de quien lo pago no mueve el balance', () => {
  /**
   * Es la propiedad sobre la que se va a apoyar la funcionalidad de gastos
   * personales: si el que pone la plata es tambien el unico que se hace cargo,
   * pone y debe lo mismo, y el neto queda intacto. El motor de balance no va a
   * necesitar ni una linea nueva para soportarlos.
   */
  it('el neto de los dos queda igual que antes', () => {
    const compartido = expense({
      amount_cents: 10_000_00,
      paid_by: SEBA,
      shares: [
        { expense_id: 'x', user_id: SEBA, share_cents: 5_000_00, weight: 1 },
        { expense_id: 'x', user_id: ELLA, share_cents: 5_000_00, weight: 1 },
      ],
    })
    const personal = expense({
      description: 'Cafe mio',
      amount_cents: 3_500_00,
      paid_by: SEBA,
      split_mode: 'percent',
      shares: [{ expense_id: 'p', user_id: SEBA, share_cents: 3_500_00, weight: 100 }],
    })

    const soloCompartido = computeNetBalances(MEMBERS, [compartido], [])
    const conPersonal = computeNetBalances(MEMBERS, [compartido, personal], [])

    expect(conPersonal.get(SEBA)).toBe(soloCompartido.get(SEBA))
    expect(conPersonal.get(ELLA)).toBe(soloCompartido.get(ELLA))
    expect(conPersonal.get(SEBA)).toBe(5_000_00)
  })

  it('vale para cualquier monto', () => {
    for (const amount of [1, 7, 99, 1_234_56, 999_999_99]) {
      const personal = expense({
        amount_cents: amount,
        paid_by: ELLA,
        split_mode: 'percent',
        shares: [{ expense_id: 'p', user_id: ELLA, share_cents: amount, weight: 100 }],
      })
      const net = computeNetBalances(MEMBERS, [personal], [])
      expect(net.get(ELLA)).toBe(0)
      expect(net.get(SEBA)).toBe(0)
    }
  })
})

describe('simplifyDebts', () => {
  it('resuelve un grupo de dos en una sola transferencia', () => {
    const debts = simplifyDebts(new Map([[SEBA, 7_500], [ELLA, -7_500]]))
    expect(debts).toEqual([{ from: ELLA, to: SEBA, amountCents: 7_500 }])
  })

  it('no genera deudas cuando todo esta saldado', () => {
    expect(simplifyDebts(new Map([[SEBA, 0], [ELLA, 0]]))).toEqual([])
  })

  it('minimiza transferencias con tres personas', () => {
    const debts = simplifyDebts(new Map([['a', 10_000], ['b', -6_000], ['c', -4_000]]))
    expect(debts).toHaveLength(2)
    expect(debts.reduce((acc, d) => acc + d.amountCents, 0)).toBe(10_000)
  })
})

describe('spendingByMember', () => {
  it('cuenta la parte de cada uno, no quien puso la plata', () => {
    const e = expense({
      amount_cents: 10_000,
      paid_by: SEBA,
      shares: [
        { expense_id: 'x', user_id: SEBA, share_cents: 7_000, weight: 70 },
        { expense_id: 'x', user_id: ELLA, share_cents: 3_000, weight: 30 },
      ],
    })
    const spent = spendingByMember([e])
    expect(spent.get(SEBA)).toBe(7_000)
    expect(spent.get(ELLA)).toBe(3_000)
  })
})
