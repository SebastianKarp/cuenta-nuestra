import { describe, expect, it } from 'vitest'
import { computeNetBalances, paidByMember, spendingByMember, summarize } from '../src/lib/balance'
import { buildCsv } from '../src/lib/export'
import {
  byCategory,
  byMonth,
  daysSinceLastEntryBy,
  filterExpenses,
  toMyShare,
  totalSpent,
} from '../src/lib/stats'
import type { Category, Expense } from '../src/lib/types'

/**
 * Los gastos personales.
 *
 * Todo lo que se prueba aca se apoya en la misma promesa: un gasto personal es
 * de una sola persona y no toca la cuenta de los dos. Si algo de este archivo
 * se pone en rojo, o el otro esta viendo algo que no tendria que ver, o el
 * balance compartido dejo de dar igual en los dos telefonos.
 *
 * La defensa de verdad esta en la base (supabase/migrations/0003_personal.sql):
 * la fila del otro no llega al dispositivo. Estos tests cubren la segunda
 * linea, la del cliente, que es la que corre cuando algo mas falla.
 */

const SEBA = 'aaaa1111-0000-0000-0000-000000000001'
const ELLA = 'bbbb2222-0000-0000-0000-000000000002'
const MEMBERS = [SEBA, ELLA]

const CATEGORIES: Category[] = [
  { id: 'cat-super', group_id: 'g1', name: 'Supermercado', emoji: '🛒', color: '#000', sort_order: 0, is_archived: false },
  { id: 'cat-cafe', group_id: 'g1', name: 'Café', emoji: '☕', color: '#000', sort_order: 1, is_archived: false },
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

/** Un personal bien formado: lo pone y lo debe la misma persona, por el total. */
function personal(owner: string, amount: number, extra: Partial<Expense> = {}): Expense {
  return expense({
    description: 'Café',
    category_id: 'cat-cafe',
    amount_cents: amount,
    paid_by: owner,
    split_mode: 'percent',
    kind: 'personal',
    shares: [{ expense_id: 'x', user_id: owner, share_cents: amount, weight: 100 }],
    ...extra,
  })
}

/** Súper de $40.000 a medias, lo puso Seba. */
const superMercado = expense({
  description: 'Súper',
  amount_cents: 40_000_00,
  paid_by: SEBA,
  shares: [
    { expense_id: 'x', user_id: SEBA, share_cents: 20_000_00, weight: 1 },
    { expense_id: 'x', user_id: ELLA, share_cents: 20_000_00, weight: 1 },
  ],
})

const miCafe = personal(SEBA, 3_500_00)
const suLibro = personal(ELLA, 18_000_00, { description: 'Libro' })

describe('el balance compartido no se entera', () => {
  it('un gasto personal no mueve el neto de nadie', () => {
    const soloCompartido = computeNetBalances(MEMBERS, [superMercado], [])
    const conPersonales = computeNetBalances(MEMBERS, [superMercado, miCafe, suLibro], [])

    expect(conPersonales.get(SEBA)).toBe(soloCompartido.get(SEBA))
    expect(conPersonales.get(ELLA)).toBe(soloCompartido.get(ELLA))
    expect(conPersonales.get(SEBA)).toBe(20_000_00)
  })

  it('tampoco lo mueve uno mal formado, con una parte del otro', () => {
    // Esto no lo puede crear ni la app ni la base (assert_personal_is_solo lo
    // rechaza). Se prueba igual porque el dia que una fila rota se cuele, el
    // sintoma no puede ser que el balance mienta.
    const roto = expense({
      description: 'Personal roto',
      amount_cents: 10_000_00,
      paid_by: SEBA,
      kind: 'personal',
      shares: [{ expense_id: 'x', user_id: ELLA, share_cents: 10_000_00, weight: 100 }],
    })

    const net = computeNetBalances(MEMBERS, [superMercado, roto], [])
    expect(net.get(SEBA)).toBe(20_000_00)
    expect(net.get(ELLA)).toBe(-20_000_00)
  })

  it('la suma de los netos sigue dando cero', () => {
    const net = computeNetBalances(MEMBERS, [superMercado, miCafe, suLibro], [])
    expect([...net.values()].reduce((a, b) => a + b, 0)).toBe(0)
  })

  it('el resumen de la pantalla de inicio no cambia', () => {
    const conPersonales = summarize(computeNetBalances(MEMBERS, [superMercado, miCafe], []), SEBA)
    expect(conPersonales.myNetCents).toBe(20_000_00)
    expect(conPersonales.isSettled).toBe(false)
  })

  it('los gráficos de comparación entre los dos los ignoran', () => {
    // Si entraran, cada teléfono sumaría los suyos y no los del otro: el mismo
    // gráfico se vería distinto en cada lado y dejaría de comparar nada.
    const gasto = spendingByMember([superMercado, miCafe, suLibro])
    expect(gasto.get(SEBA)).toBe(20_000_00)
    expect(gasto.get(ELLA)).toBe(20_000_00)

    const puesto = paidByMember([superMercado, miCafe, suLibro])
    expect(puesto.get(SEBA)).toBe(40_000_00)
    expect(puesto.get(ELLA)).toBeUndefined()
  })
})

describe('alcance: quién ve qué', () => {
  const todos = [superMercado, miCafe, suLibro]

  it('por defecto un gasto personal no aparece', () => {
    const visible = filterExpenses(todos)
    expect(visible).toEqual([superMercado])
  })

  it('el total del mes compartido no los suma', () => {
    expect(totalSpent(filterExpenses(todos))).toBe(40_000_00)
  })

  it("'personal' devuelve solo los míos, nunca los del otro", () => {
    const visible = filterExpenses(todos, { scope: 'personal', meId: SEBA })
    expect(visible).toEqual([miCafe])
  })

  it("'mine' suma lo compartido y mis personales, sin los del otro", () => {
    const visible = filterExpenses(todos, { scope: 'mine', meId: SEBA })
    expect(visible).toEqual([superMercado, miCafe])
  })

  it('sin meId un alcance personal no devuelve nada, en vez de devolver de más', () => {
    // Falla hacia el vacío: una pantalla vacía se nota y se arregla; una que
    // muestra los gastos del otro no se nota hasta que ya pasó.
    expect(filterExpenses(todos, { scope: 'personal' })).toEqual([])
    expect(filterExpenses(todos, { scope: 'mine' })).toEqual([superMercado])
  })

  it('los gastos borrados siguen fuera en cualquier alcance', () => {
    const borrado = personal(SEBA, 5_000_00, { deleted_at: '2026-09-11T10:00:00Z' })
    expect(filterExpenses([borrado], { scope: 'personal', meId: SEBA })).toEqual([])
  })
})

describe('mi parte de la plata', () => {
  it('reescribe el gasto compartido a lo que me tocó', () => {
    const [proyectado] = toMyShare([superMercado], SEBA)
    expect(proyectado?.amount_cents).toBe(20_000_00)
    expect(proyectado?.shares).toHaveLength(1)
    expect(proyectado?.shares[0]?.user_id).toBe(SEBA)
  })

  it('deja intacto lo que ya era todo mío', () => {
    expect(toMyShare([miCafe], SEBA)[0]).toBe(miCafe)
  })

  it('no toca el gasto original', () => {
    toMyShare([superMercado], SEBA)
    expect(superMercado.amount_cents).toBe(40_000_00)
    expect(superMercado.shares).toHaveLength(2)
  })

  it('descarta los gastos en los que no me toca nada', () => {
    const suyoEntero = expense({
      amount_cents: 9_000_00,
      paid_by: ELLA,
      shares: [
        { expense_id: 'x', user_id: ELLA, share_cents: 9_000_00, weight: 100 },
        { expense_id: 'x', user_id: SEBA, share_cents: 0, weight: 0 },
      ],
    })
    expect(toMyShare([suyoEntero], SEBA)).toEqual([])
  })

  it('"todo lo mío" es mi parte de lo compartido más mis personales', () => {
    const mios = toMyShare(filterExpenses([superMercado, miCafe, suLibro], { scope: 'mine', meId: SEBA }), SEBA)
    expect(totalSpent(mios)).toBe(20_000_00 + 3_500_00)
  })

  it('las categorías se arman con mi parte, no con el total', () => {
    const mios = toMyShare(filterExpenses([superMercado, miCafe], { scope: 'mine', meId: SEBA }), SEBA)
    const slices = byCategory(mios, CATEGORIES)
    expect(slices.find((s) => s.categoryId === 'cat-super')?.totalCents).toBe(20_000_00)
    expect(slices.find((s) => s.categoryId === 'cat-cafe')?.totalCents).toBe(3_500_00)
  })

  it('la serie de meses tampoco mezcla lo del otro', () => {
    const compartido = byMonth(filterExpenses([superMercado, miCafe, suLibro]), MEMBERS, 1, '2026-09')
    expect(compartido[0]?.totalCents).toBe(40_000_00)
  })
})

describe('el resto de la app', () => {
  it('el aviso de "hace días que no anotás" ignora los personales', () => {
    // Anotar el café de uno no dice nada sobre si el súper de los dos quedó
    // anotado, que es lo único que ese aviso vigila.
    const cafeDeHoy = personal(SEBA, 3_500_00, { created_at: '2026-09-20T10:00:00Z' })
    const superViejo = expense({
      amount_cents: 1_000_00,
      paid_by: SEBA,
      created_at: '2026-09-10T10:00:00Z',
      shares: [{ expense_id: 'x', user_id: SEBA, share_cents: 1_000_00, weight: 1 }],
    })

    expect(daysSinceLastEntryBy([superViejo, cafeDeHoy], SEBA, '2026-09-20')).toBe(10)
  })

  it('el CSV los marca como personales', () => {
    const csv = buildCsv([superMercado, miCafe], CATEGORIES, (id) => (id === SEBA ? 'Seba' : 'Ella'))
    const filas = csv.trim().split('\r\n')
    expect(filas.filter((f) => f.endsWith(',personal,app,')).length).toBe(1)
    expect(filas.filter((f) => f.includes(',gasto,app,')).length).toBe(2)
  })
})
