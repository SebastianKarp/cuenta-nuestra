import { describe, expect, it } from 'vitest'
import { monthCash, outOfPocket, salaryFor, salaryHistory } from '../src/lib/cash'
import type { Expense, Income, Salary, Settlement, UUID } from '../src/lib/types'

/**
 * Tu cuenta.
 *
 * El caso que hay que tener siempre a mano: sueldo de $2.000.000, súper de
 * $50.000 y cena de $40.000 (los dos a medias, los dos pagados por vos) y
 * $10.000 de gasto personal.
 *
 *   te costó            $55.000   (25 + 20 + 10)
 *   salió de tu cuenta $100.000   (50 + 40 + 10)
 *   te queda         $1.900.000
 *   a favor             $45.000   cuando el otro salde
 *
 * Que esos números no se mezclen es todo el punto de este archivo.
 */

const SEBA: UUID = 'aaaa1111-0000-0000-0000-000000000001'
const ELLA: UUID = 'bbbb2222-0000-0000-0000-000000000002'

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
    spent_at: '2026-09-10',
    split_mode: 'equal',
    notes: null,
    source: 'app',
    kind: 'expense',
    receipt_path: null,
    recurring_id: null,
    client_key: `key-${seq}`,
    created_by: partial.paid_by,
    created_at: '2026-09-10T10:00:00Z',
    updated_at: '2026-09-10T10:00:00Z',
    deleted_at: null,
    ...partial,
  } as Expense
}

function salary(userId: UUID, startsOn: string, amount: number): Salary {
  seq += 1
  return {
    id: `sal-${seq}`,
    group_id: 'g1',
    user_id: userId,
    amount_cents: amount,
    currency: 'ARS',
    starts_on: startsOn,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

function income(userId: UUID, receivedOn: string, amount: number, description = 'Freelance'): Income {
  seq += 1
  return {
    id: `inc-${seq}`,
    group_id: 'g1',
    user_id: userId,
    description,
    amount_cents: amount,
    currency: 'ARS',
    received_on: receivedOn,
    client_key: `ikey-${seq}`,
    created_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
    deleted_at: null,
  }
}

function settlement(from: UUID, to: UUID, amount: number, settledAt = '2026-09-30'): Settlement {
  seq += 1
  return {
    id: `set-${seq}`,
    group_id: 'g1',
    from_user: from,
    to_user: to,
    amount_cents: amount,
    currency: 'ARS',
    method: 'transferencia',
    settled_at: settledAt,
    note: null,
    client_key: `skey-${seq}`,
    created_by: from,
    created_at: '2026-09-30T10:00:00Z',
    deleted_at: null,
  }
}

const superMercado = expense({
  description: 'Súper',
  amount_cents: 50_000_00,
  paid_by: SEBA,
  shares: [
    { expense_id: 'x', user_id: SEBA, share_cents: 25_000_00, weight: 1 },
    { expense_id: 'x', user_id: ELLA, share_cents: 25_000_00, weight: 1 },
  ],
})

const cena = expense({
  description: 'Cena',
  amount_cents: 40_000_00,
  paid_by: SEBA,
  shares: [
    { expense_id: 'x', user_id: SEBA, share_cents: 20_000_00, weight: 1 },
    { expense_id: 'x', user_id: ELLA, share_cents: 20_000_00, weight: 1 },
  ],
})

const miPersonal = expense({
  description: 'Café',
  amount_cents: 10_000_00,
  paid_by: SEBA,
  kind: 'personal',
  split_mode: 'percent',
  shares: [{ expense_id: 'x', user_id: SEBA, share_cents: 10_000_00, weight: 100 }],
})

const GASTOS = [superMercado, cena, miPersonal]

describe('el sueldo tiene historia', () => {
  const historial = [
    salary(SEBA, '2026-03-01', 2_000_000_00),
    salary(SEBA, '2026-08-01', 2_400_000_00),
    salary(ELLA, '2026-03-01', 1_500_000_00),
  ]

  it('un mes usa el sueldo vigente en ese momento', () => {
    expect(salaryFor(historial, '2026-05', SEBA)).toBe(2_000_000_00)
    expect(salaryFor(historial, '2026-09', SEBA)).toBe(2_400_000_00)
  })

  it('el mes en que empieza ya usa el nuevo', () => {
    expect(salaryFor(historial, '2026-08', SEBA)).toBe(2_400_000_00)
  })

  it('cargar un aumento no reescribe los meses viejos', () => {
    // Lo que rompía si el sueldo fuera un número que se pisa: julio pasaría a
    // calcularse con el sueldo de agosto y diría que sobró plata que no hubo.
    const antes = salaryFor(historial, '2026-07', SEBA)
    const conAumento = salaryFor([...historial, salary(SEBA, '2026-11-01', 3_000_000_00)], '2026-07', SEBA)
    expect(conAumento).toBe(antes)
  })

  it('antes del primer sueldo cargado no hay sueldo, y eso no es cero', () => {
    // Cero diría "ese mes no cobraste". null dice "la app no sabe", que es la
    // verdad y por eso no muestra un "te queda" inventado.
    expect(salaryFor(historial, '2026-02', SEBA)).toBeNull()
  })

  it('el sueldo del otro no se mezcla con el propio', () => {
    expect(salaryFor(historial, '2026-09', ELLA)).toBe(1_500_000_00)
  })

  it('el historial sale del cambio más nuevo al más viejo', () => {
    expect(salaryHistory(historial, SEBA).map((s) => s.starts_on)).toEqual(['2026-08-01', '2026-03-01'])
    expect(salaryHistory(historial, ELLA)).toHaveLength(1)
  })
})

describe('lo que salió de tu bolsillo', () => {
  it('cuenta el gasto entero, no tu parte', () => {
    expect(outOfPocket(GASTOS, SEBA, '2026-09')).toBe(100_000_00)
  })

  it('no cuenta lo que puso el otro, aunque te toque la mitad', () => {
    const suyo = expense({
      amount_cents: 30_000_00,
      paid_by: ELLA,
      shares: [
        { expense_id: 'x', user_id: SEBA, share_cents: 15_000_00, weight: 1 },
        { expense_id: 'x', user_id: ELLA, share_cents: 15_000_00, weight: 1 },
      ],
    })
    expect(outOfPocket([...GASTOS, suyo], SEBA, '2026-09')).toBe(100_000_00)
  })

  it('un préstamo que diste también salió de tu cuenta', () => {
    const prestamo = expense({
      description: 'Le presté',
      amount_cents: 150_000_00,
      paid_by: SEBA,
      kind: 'loan',
      shares: [{ expense_id: 'x', user_id: ELLA, share_cents: 150_000_00, weight: 100 }],
    })
    expect(outOfPocket([prestamo], SEBA, '2026-09')).toBe(150_000_00)
  })

  it('ignora los borrados y los de otro mes', () => {
    const borrado = expense({
      amount_cents: 9_000_00,
      paid_by: SEBA,
      deleted_at: '2026-09-11T00:00:00Z',
      shares: [{ expense_id: 'x', user_id: SEBA, share_cents: 9_000_00, weight: 1 }],
    })
    const otroMes = expense({
      amount_cents: 7_000_00,
      paid_by: SEBA,
      spent_at: '2026-08-15',
      shares: [{ expense_id: 'x', user_id: SEBA, share_cents: 7_000_00, weight: 1 }],
    })
    expect(outOfPocket([...GASTOS, borrado, otroMes], SEBA, '2026-09')).toBe(100_000_00)
  })

  it('convierte a la moneda del grupo', () => {
    const enDolares = expense({
      amount_cents: 100_00,
      currency: 'USD',
      fx_rate: 1200,
      paid_by: SEBA,
      shares: [{ expense_id: 'x', user_id: SEBA, share_cents: 100_00, weight: 1 }],
    })
    expect(outOfPocket([enDolares], SEBA, '2026-09')).toBe(120_000_00)
  })
})

describe('el mes completo', () => {
  const salarios = [salary(SEBA, '2026-03-01', 2_000_000_00)]

  it('el ejemplo de arriba, número por número', () => {
    const c = monthCash({
      userId: SEBA,
      monthKey: '2026-09',
      expenses: GASTOS,
      settlements: [],
      salaries: salarios,
      incomes: [],
    })

    expect(c.salaryCents).toBe(2_000_000_00)
    expect(c.spentCents).toBe(100_000_00)
    expect(c.leftCents).toBe(1_900_000_00)
  })

  it('un ingreso suelto suma', () => {
    const c = monthCash({
      userId: SEBA,
      monthKey: '2026-09',
      expenses: GASTOS,
      settlements: [],
      salaries: salarios,
      incomes: [income(SEBA, '2026-09-12', 300_000_00)],
    })
    expect(c.extraCents).toBe(300_000_00)
    expect(c.leftCents).toBe(2_200_000_00)
  })

  it('los ingresos del otro no se cuentan', () => {
    const c = monthCash({
      userId: SEBA,
      monthKey: '2026-09',
      expenses: GASTOS,
      settlements: [],
      salaries: salarios,
      incomes: [income(ELLA, '2026-09-12', 999_000_00)],
    })
    expect(c.extraCents).toBe(0)
  })

  it('saldar mueve plata de verdad: entra si te pagan, sale si pagás', () => {
    const meDevuelven = monthCash({
      userId: SEBA,
      monthKey: '2026-09',
      expenses: GASTOS,
      settlements: [settlement(ELLA, SEBA, 45_000_00)],
      salaries: salarios,
      incomes: [],
    })
    expect(meDevuelven.settledInCents).toBe(45_000_00)
    expect(meDevuelven.leftCents).toBe(1_945_000_00)

    const pagoYo = monthCash({
      userId: SEBA,
      monthKey: '2026-09',
      expenses: [],
      settlements: [settlement(SEBA, ELLA, 45_000_00)],
      salaries: salarios,
      incomes: [],
    })
    expect(pagoYo.settledOutCents).toBe(45_000_00)
    expect(pagoYo.leftCents).toBe(1_955_000_00)
  })

  it('sin nada que haya entrado no inventa un saldo', () => {
    const c = monthCash({
      userId: SEBA,
      monthKey: '2026-09',
      expenses: GASTOS,
      settlements: [],
      salaries: [],
      incomes: [],
    })
    // Lo que salió sí se sabe, y se muestra igual. Lo que queda, no.
    expect(c.spentCents).toBe(100_000_00)
    expect(c.leftCents).toBeNull()
  })

  it('alcanza con un ingreso suelto: no hace falta tener sueldo', () => {
    // Quien factura en vez de cobrar un sueldo tiene que poder llevar la cuenta
    // igual. Atar el número al sueldo lo dejaba afuera para siempre.
    const c = monthCash({
      userId: SEBA,
      monthKey: '2026-09',
      expenses: GASTOS,
      settlements: [],
      salaries: [],
      incomes: [income(SEBA, '2026-09-05', 800_000_00, 'Factura')],
    })
    expect(c.salaryCents).toBeNull()
    expect(c.inCents).toBe(800_000_00)
    expect(c.leftCents).toBe(700_000_00)
  })

  it('lo que te devuelven al saldar no alcanza para armar el mes', () => {
    // Es plata que vuelve, no plata que entró. Si fuera lo único del mes,
    // "te queda" estaría midiendo otra cosa.
    const c = monthCash({
      userId: SEBA,
      monthKey: '2026-09',
      expenses: [],
      settlements: [settlement(ELLA, SEBA, 45_000_00)],
      salaries: [],
      incomes: [],
    })
    expect(c.settledInCents).toBe(45_000_00)
    expect(c.leftCents).toBeNull()
  })

  it('no arrastra el saldo del mes anterior', () => {
    // A propósito: es "lo que queda de lo que entró este mes", no un saldo
    // bancario. La app no ve la cuenta y no puede fingir que sí.
    const agosto = monthCash({
      userId: SEBA,
      monthKey: '2026-08',
      expenses: [],
      settlements: [],
      salaries: salarios,
      incomes: [],
    })
    expect(agosto.leftCents).toBe(2_000_000_00)

    const septiembre = monthCash({
      userId: SEBA,
      monthKey: '2026-09',
      expenses: GASTOS,
      settlements: [],
      salaries: salarios,
      incomes: [],
    })
    expect(septiembre.leftCents).toBe(1_900_000_00)
  })

  it('gastar más de lo que entró da negativo, no cero', () => {
    const c = monthCash({
      userId: SEBA,
      monthKey: '2026-09',
      expenses: [
        expense({
          amount_cents: 3_000_000_00,
          paid_by: SEBA,
          shares: [{ expense_id: 'x', user_id: SEBA, share_cents: 3_000_000_00, weight: 1 }],
        }),
      ],
      settlements: [],
      salaries: salarios,
      incomes: [],
    })
    expect(c.leftCents).toBe(-1_000_000_00)
  })
})
