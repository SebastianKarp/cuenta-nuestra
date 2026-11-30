import { describe, expect, it } from 'vitest'
import { paidByMember, spendingByMember } from '../src/lib/balance'
import {
  biggestExpenses,
  compareToPreviousMonth,
  daysSinceLastEntryBy,
  findPossibleDuplicates,
  byCategory,
  byMonth,
  filterExpenses,
  isSpending,
  totalLent,
  totalSpent,
} from '../src/lib/stats'
import type { Category, Expense } from '../src/lib/types'

const SEBA = 'aaaa1111-0000-0000-0000-000000000001'
const ELLA = 'bbbb2222-0000-0000-0000-000000000002'

const CATEGORIES: Category[] = [
  { id: 'cat-super', group_id: 'g1', name: 'Supermercado', emoji: '🛒', color: '#000', sort_order: 0, is_archived: false },
]

let seq = 0
function expense(partial: Partial<Expense> & Pick<Expense, 'amount_cents' | 'paid_by' | 'shares'>): Expense {
  seq += 1
  return {
    id: `exp-${seq}`,
    group_id: 'g1',
    bucket_id: null,
    category_id: 'cat-super',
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

/** Carniceria $40.000 a medias, pagada por Seba. */
const carniceria = expense({
  description: 'Carniceria',
  amount_cents: 40_000_00,
  paid_by: SEBA,
  shares: [
    { expense_id: 'c', user_id: SEBA, share_cents: 20_000_00, weight: 1 },
    { expense_id: 'c', user_id: ELLA, share_cents: 20_000_00, weight: 1 },
  ],
})

/** Ana le presta $50.000 a Seba: no es consumo, es plata que cambio de mano. */
const prestamo = expense({
  description: 'Prestamo a Sebi',
  amount_cents: 50_000_00,
  paid_by: ELLA,
  kind: 'loan',
  category_id: null,
  split_mode: 'percent',
  shares: [
    { expense_id: 'p', user_id: SEBA, share_cents: 50_000_00, weight: 100 },
    { expense_id: 'p', user_id: ELLA, share_cents: 0, weight: 0 },
  ],
})

const TODO = [carniceria, prestamo]

describe('findPossibleDuplicates', () => {
  // Salieron a cenar el 10. Ana lo anota mientras Seba paga.
  const cena = expense({
    description: 'Cena',
    amount_cents: 20_000_00,
    paid_by: SEBA,
    created_by: ELLA,
    spent_at: '2026-09-10',
    shares: [
      { expense_id: 'c', user_id: SEBA, share_cents: 10_000_00, weight: 1 },
      { expense_id: 'c', user_id: ELLA, share_cents: 10_000_00, weight: 1 },
    ],
  })

  const candidato = { amountCents: 20_000_00, spentAt: '2026-09-10', kind: 'expense' as const }

  it('avisa cuando ya hay uno igual el mismo dia', () => {
    expect(findPossibleDuplicates([cena], candidato)).toHaveLength(1)
  })

  it('no le importa que la descripcion sea distinta', () => {
    // Es el punto: Ana puso "Cena" y Seba escribe "Cena afuera".
    expect(findPossibleDuplicates([cena], candidato)[0]!.description).toBe('Cena')
  })

  it('alcanza un dia de diferencia, porque el que anota tarde usa la fecha de hoy', () => {
    expect(findPossibleDuplicates([cena], { ...candidato, spentAt: '2026-09-11' })).toHaveLength(1)
    expect(findPossibleDuplicates([cena], { ...candidato, spentAt: '2026-09-09' })).toHaveLength(1)
  })

  it('a dos dias ya no avisa', () => {
    expect(findPossibleDuplicates([cena], { ...candidato, spentAt: '2026-09-12' })).toEqual([])
  })

  it('no avisa si el monto es distinto, aunque sea por un peso', () => {
    expect(findPossibleDuplicates([cena], { ...candidato, amountCents: 20_000_01 })).toEqual([])
  })

  it('no confunde un prestamo con un gasto del mismo monto', () => {
    const prestamoIgual = expense({
      amount_cents: 20_000_00,
      paid_by: SEBA,
      kind: 'loan',
      spent_at: '2026-09-10',
      shares: [{ expense_id: 'p', user_id: ELLA, share_cents: 20_000_00, weight: 100 }],
    })
    expect(findPossibleDuplicates([prestamoIgual], candidato)).toEqual([])
    expect(findPossibleDuplicates([cena], { ...candidato, kind: 'loan' })).toEqual([])
  })

  it('un gasto no es duplicado de si mismo al editarlo', () => {
    expect(findPossibleDuplicates([cena], { ...candidato, excludeId: cena.id })).toEqual([])
  })

  it('ignora los borrados', () => {
    const borrada = { ...cena, deleted_at: '2026-09-11T00:00:00Z' }
    expect(findPossibleDuplicates([borrada], candidato)).toEqual([])
  })

  it('pone primero el del dia exacto', () => {
    const diaAntes = { ...cena, id: 'otro', spent_at: '2026-09-09' }
    const resultado = findPossibleDuplicates([diaAntes, cena], candidato)
    expect(resultado[0]!.spent_at).toBe('2026-09-10')
  })

  it('no dispara con monto cero', () => {
    expect(findPossibleDuplicates([cena], { ...candidato, amountCents: 0 })).toEqual([])
  })

  it('compara ya convertido a la moneda del grupo', () => {
    // 100 reales a 200 = $20.000, el mismo monto que la cena.
    const enReales = expense({
      amount_cents: 100_00,
      currency: 'BRL',
      fx_rate: 200,
      paid_by: SEBA,
      spent_at: '2026-09-10',
      shares: [{ expense_id: 'r', user_id: SEBA, share_cents: 100_00, weight: 1 }],
    })
    expect(findPossibleDuplicates([enReales], candidato)).toHaveLength(1)
  })
})

describe('daysSinceLastEntryBy', () => {
  const anotadoPor = (userId: string, createdAt: string, source: Expense['source'] = 'app') =>
    expense({
      amount_cents: 1_000_00,
      paid_by: userId,
      created_by: userId,
      created_at: createdAt,
      source,
      shares: [{ expense_id: 'x', user_id: userId, share_cents: 1_000_00, weight: 1 }],
    })

  it('cuenta desde la ultima vez que la persona cargo algo', () => {
    const lista = [anotadoPor(SEBA, '2026-09-07T20:00:00Z'), anotadoPor(SEBA, '2026-09-01T10:00:00Z')]
    expect(daysSinceLastEntryBy(lista, SEBA, '2026-09-10')).toBe(3)
  })

  it('da cero si anoto hoy', () => {
    expect(daysSinceLastEntryBy([anotadoPor(SEBA, '2026-09-10T08:00:00Z')], SEBA, '2026-09-10')).toBe(0)
  })

  it('mira a cada uno por separado', () => {
    const lista = [anotadoPor(ELLA, '2026-09-09T20:00:00Z'), anotadoPor(SEBA, '2026-09-02T20:00:00Z')]
    expect(daysSinceLastEntryBy(lista, ELLA, '2026-09-10')).toBe(1)
    expect(daysSinceLastEntryBy(lista, SEBA, '2026-09-10')).toBe(8)
  })

  it('los recurrentes no tapan el olvido', () => {
    // El alquiler se cargo solo ayer, pero la persona no anota hace una semana.
    const lista = [
      anotadoPor(SEBA, '2026-09-09T00:00:00Z', 'recurring'),
      anotadoPor(SEBA, '2026-09-03T20:00:00Z'),
    ]
    expect(daysSinceLastEntryBy(lista, SEBA, '2026-09-10')).toBe(7)
  })

  it('no reprocha nada a quien todavia no cargo nunca', () => {
    expect(daysSinceLastEntryBy([], SEBA, '2026-09-10')).toBeNull()
  })

  it('ignora lo borrado', () => {
    const borrado = { ...anotadoPor(SEBA, '2026-09-09T20:00:00Z'), deleted_at: '2026-09-09T21:00:00Z' }
    const lista = [borrado, anotadoPor(SEBA, '2026-09-04T20:00:00Z')]
    expect(daysSinceLastEntryBy(lista, SEBA, '2026-09-10')).toBe(6)
  })
})

describe('los prestamos no cuentan como consumo', () => {
  it('isSpending distingue gasto de prestamo', () => {
    expect(isSpending(carniceria)).toBe(true)
    expect(isSpending(prestamo)).toBe(false)
  })

  it('quedan fuera del total gastado', () => {
    expect(totalSpent(TODO)).toBe(40_000_00)
    expect(totalLent(TODO)).toBe(50_000_00)
  })

  it('filterExpenses los excluye por defecto y los devuelve si se piden', () => {
    expect(filterExpenses(TODO)).toHaveLength(1)
    expect(filterExpenses(TODO, { includeLoans: true })).toHaveLength(2)
  })

  it('no aparecen en ninguna categoria', () => {
    const slices = byCategory(TODO, CATEGORIES)
    expect(slices).toHaveLength(1)
    expect(slices[0]!.name).toBe('Supermercado')
    expect(slices[0]!.totalCents).toBe(40_000_00)
    // Y la unica categoria se lleva el 100%, no el 44%.
    expect(slices[0]!.share).toBe(1)
  })

  it('no inflan la serie mensual', () => {
    const months = byMonth(TODO, [SEBA, ELLA], 1, '2026-09')
    expect(months[0]!.totalCents).toBe(40_000_00)
    expect(months[0]!.perMember[SEBA]).toBe(20_000_00)
    expect(months[0]!.perMember[ELLA]).toBe(20_000_00)
  })

  it('no distorsionan cuanto gasto ni cuanto adelanto cada uno', () => {
    expect(spendingByMember(TODO).get(SEBA)).toBe(20_000_00)
    expect(spendingByMember(TODO).get(ELLA)).toBe(20_000_00)
    // Ana puso 50.000 de prestamo, pero no adelanto nada del gasto compartido.
    expect(paidByMember(TODO).get(SEBA)).toBe(40_000_00)
    expect(paidByMember(TODO).get(ELLA)).toBeUndefined()
  })

  it('no se cuelan en "los mas grandes", aunque sean el monto mayor', () => {
    const top = biggestExpenses(TODO)
    expect(top).toHaveLength(1)
    expect(top[0]!.description).toBe('Carniceria')
  })
})

describe('comparación con el mes pasado', () => {
  /**
   * Esto salió del uso real: el 2 de noviembre la app decía "↓ 96% vs mes
   * pasado" porque comparaba dos días contra los treinta y uno de octubre. Ese
   * cartel iba a aparecer los primeros días de todos los meses, no significaba
   * nada, y encima asustaba.
   */
  function gasto(spentAt: string, monto: number): Expense {
    return expense({
      spent_at: spentAt,
      amount_cents: monto,
      paid_by: SEBA,
      shares: [{ expense_id: 'x', user_id: SEBA, share_cents: monto, weight: 1 }],
    })
  }

  // Octubre: 100.000 el día 1 y 900.000 repartidos más adelante.
  // Noviembre: 120.000 el día 1.
  const LISTA = [
    gasto('2026-10-01', 100_000_00),
    gasto('2026-10-15', 500_000_00),
    gasto('2026-10-28', 400_000_00),
    gasto('2026-11-01', 120_000_00),
  ]

  it('mientras el mes está en curso, compara hasta el mismo día', () => {
    const c = compareToPreviousMonth(LISTA, '2026-11', '2026-11-02')
    expect(c.currentCents).toBe(120_000_00)
    // Del 1 al 2 de octubre hubo 100.000, no el millón entero.
    expect(c.previousCents).toBe(100_000_00)
    expect(c.changeRatio).toBeCloseTo(0.2)
    expect(c.partial).toBe(true)
  })

  it('el mes entero se compara entero', () => {
    const c = compareToPreviousMonth(LISTA, '2026-10', '2026-11-02')
    expect(c.currentCents).toBe(1_000_000_00)
    expect(c.partial).toBe(false)
  })

  it('compara la misma cantidad de días, incluso al cerrar el mes', () => {
    // El 30 de noviembre van 30 días; octubre tuvo 31. Se compara contra el
    // 1-30 de octubre, dejando el 31 afuera: 30 días contra 30.
    const conUltimoDia = [...LISTA, gasto('2026-10-31', 700_000_00)]
    const c = compareToPreviousMonth(conUltimoDia, '2026-11', '2026-11-30')
    expect(c.previousCents).toBe(1_000_000_00)
    expect(c.partial).toBe(true)
  })

  it('si el mes pasado tuvo menos días, se toma entero', () => {
    // 31 de marzo contra febrero: febrero no tiene día 31, así que lo más
    // parecido que existe es febrero completo.
    const marzo = [gasto('2026-02-28', 50_000_00), gasto('2026-03-31', 10_000_00)]
    const c = compareToPreviousMonth(marzo, '2026-03', '2026-03-31')
    expect(c.previousCents).toBe(50_000_00)
  })

  it('sin nada el mes pasado no inventa un porcentaje', () => {
    // Dividir por cero no dice nada: la pantalla no muestra el cartel.
    const c = compareToPreviousMonth([gasto('2026-11-01', 1_000_00)], '2026-11', '2026-11-02')
    expect(c.changeRatio).toBeNull()
  })
})
