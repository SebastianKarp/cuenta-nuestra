import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { computeNetBalances, summarize } from '../lib/balance'
import { advance, todayISO } from '../lib/recurring'
import { splitAmount } from '../lib/split'
import type {
  Category,
  Expense,
  Group,
  GroupMember,
  Income,
  RecurringRule,
  Salary,
  Settlement,
  UUID,
} from '../lib/types'
import { AppCtx, type AppValue, type NewExpenseInput } from './AppContext'

/**
 * Modo demo: la app entera funcionando con datos de mentira, en memoria.
 *
 * Existe por dos razones concretas: probarla y mostrarsela a la otra persona
 * antes de crear la cuenta de Supabase, y poder revisar las pantallas sin
 * levantar una base. Se activa con VITE_DEMO=1 y no toca la red ni una sola vez.
 *
 * Es un segundo proveedor del MISMO contrato (AppValue), no un segundo camino
 * dentro del proveedor real: la app no sabe cual de los dos la esta alimentando.
 */

const YO: UUID = '00000000-0000-4000-8000-000000000001'
const ELLA: UUID = '00000000-0000-4000-8000-000000000002'

const GROUP: Group = {
  id: 'demo-group',
  name: 'Casa',
  currency: 'ARS',
  created_by: YO,
  created_at: '2026-01-01T00:00:00Z',
}

const MEMBERS: GroupMember[] = [
  {
    group_id: GROUP.id,
    user_id: YO,
    role: 'owner',
    default_share_bps: 6000,
    joined_at: '2026-01-01T00:00:00Z',
    profile: { id: YO, display_name: 'Seba', avatar_url: null },
  },
  {
    group_id: GROUP.id,
    user_id: ELLA,
    role: 'member',
    default_share_bps: 4000,
    joined_at: '2026-01-02T00:00:00Z',
    profile: { id: ELLA, display_name: 'Ana', avatar_url: null },
  },
]

/** Lo fijo de un sueldo del demo; lo que cambia es el monto y desde cuándo. */
const PLANTILLA_SUELDO = {
  group_id: GROUP.id,
  user_id: YO,
  currency: 'ARS',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} satisfies Omit<Salary, 'id' | 'amount_cents' | 'starts_on'>

const CATS: [string, string, string][] = [
  ['Supermercado', '🛒', '#4F86F7'],
  ['Comida afuera', '🍕', '#F2994A'],
  ['Hogar', '🏠', '#56C1A0'],
  ['Servicios', '💡', '#F2C94C'],
  ['Transporte', '🚌', '#9B84EC'],
  ['Salud', '💊', '#EB5757'],
  ['Ocio', '🎬', '#EC72B8'],
  ['Mascotas', '🐾', '#B08968'],
]

const CATEGORIES: Category[] = CATS.map(([name, emoji, color], i) => ({
  id: `cat-${i}`,
  group_id: GROUP.id,
  name,
  emoji,
  color,
  sort_order: i,
  is_archived: false,
}))

/** Semilla fija: la demo se ve igual en todos los dispositivos. */
function makeRandom(seed: number) {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}

function buildExpenses(): Expense[] {
  const random = makeRandom(7)
  const today = todayISO()
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))

  // Montos en pesos; se pasan a centavos mas abajo.
  const plantillas: [string, number, number][] = [
    ['Súper del jueves', 0, 48_000],
    ['Verdulería', 0, 12_500],
    ['Pizza del viernes', 1, 22_000],
    ['Café', 1, 6_800],
    ['Luz', 3, 31_400],
    ['Internet', 3, 28_900],
    ['Gas', 3, 18_200],
    ['Nafta', 4, 45_000],
    ['SUBE', 4, 8_000],
    ['Farmacia', 5, 14_600],
    ['Cine', 6, 19_000],
    ['Alimento del perro', 7, 26_500],
    ['Ferretería', 2, 9_900],
    ['Cortina nueva', 2, 62_000],
  ]

  const out: Expense[] = []
  let n = 0

  for (let back = 5; back >= 0; back--) {
    const total = year * 12 + (month - 1) - back
    const y = Math.floor(total / 12)
    const m = (total % 12) + 1
    const cuantos = back === 0 ? 7 : 9

    for (let i = 0; i < cuantos; i++) {
      const [descripcion, catIndex, base] = plantillas[Math.floor(random() * plantillas.length)]!
      const amount = Math.round((base * 100 * (0.75 + random() * 0.6)) / 10000) * 10000
      // En el mes en curso no hay gastos del futuro: el tope es hoy.
      const maxDay = back === 0 ? Number(today.slice(8, 10)) : 28
      const day = 1 + Math.floor(random() * maxDay)
      const paidBy = random() < 0.55 ? YO : ELLA
      const mode = random() < 0.75 ? 'equal' : 'percent'
      const weights =
        mode === 'equal'
          ? [
              { userId: YO, weight: 1 },
              { userId: ELLA, weight: 1 },
            ]
          : [
              { userId: YO, weight: 60 },
              { userId: ELLA, weight: 40 },
            ]
      const lines = splitAmount(amount, mode, weights)
      n += 1
      const id = `demo-exp-${n}`
      const spentAt = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      if (spentAt > today) continue

      out.push({
        id,
        group_id: GROUP.id,
        bucket_id: null,
        category_id: `cat-${catIndex}`,
        description: descripcion,
        amount_cents: amount,
        currency: 'ARS',
        fx_rate: 1,
        paid_by: paidBy,
        spent_at: spentAt,
        split_mode: mode,
        notes: null,
        source: 'app',
        kind: 'expense',
        receipt_path: null,
        recurring_id: null,
        client_key: id,
        created_by: paidBy,
        created_at: `${spentAt}T12:00:00Z`,
        updated_at: `${spentAt}T12:00:00Z`,
        deleted_at: null,
        shares: lines.map((l) => ({
          expense_id: id,
          user_id: l.userId,
          share_cents: l.shareCents,
          weight: l.weight,
        })),
      })
    }
  }

  // Un prestamo, para que se vea como se comporta: mueve el balance entero y
  // no aparece en ninguna estadistica de gasto.
  const loanDay = Math.max(1, Number(today.slice(8, 10)) - 1)
  const loanDate = `${today.slice(0, 8)}${String(loanDay).padStart(2, '0')}`
  out.push({
    id: 'demo-loan-1',
    group_id: GROUP.id,
    bucket_id: null,
    category_id: null,
    description: 'Préstamo para el auto',
    amount_cents: 150_000_00,
    currency: 'ARS',
    fx_rate: 1,
    paid_by: ELLA,
    spent_at: loanDate,
    split_mode: 'percent',
    notes: null,
    source: 'app',
    kind: 'loan',
    receipt_path: null,
    recurring_id: null,
    client_key: 'demo-loan-1',
    created_by: ELLA,
    created_at: `${loanDate}T12:00:00Z`,
    updated_at: `${loanDate}T12:00:00Z`,
    deleted_at: null,
    shares: [
      { expense_id: 'demo-loan-1', user_id: YO, share_cents: 150_000_00, weight: 100 },
      { expense_id: 'demo-loan-1', user_id: ELLA, share_cents: 0, weight: 0 },
    ],
  })

  // Gastos personales. Uno de cada uno, a proposito: el de ella esta aca para
  // comprobar que la app no lo muestra nunca, ni en la lista, ni en el total,
  // ni en el balance. En la app de verdad esa fila ni siquiera llega al
  // telefono (la policy de la base no la manda), pero el demo corre sin base y
  // es el unico lugar donde se puede ver el filtro del cliente haciendo su
  // trabajo.
  const personales: [string, string, number, number, string][] = [
    ['Café', 'cat-1', 3_500_00, 1, YO],
    ['Peluquería', 'cat-5', 22_000_00, 6, YO],
    ['Zapatillas', 'cat-6', 89_000_00, 11, YO],
    ['Libro', 'cat-6', 18_000_00, 3, ELLA],
  ]

  for (const [descripcion, catIndex, amount, diasAtras, duenio] of personales) {
    const day = Math.max(1, Number(today.slice(8, 10)) - diasAtras)
    const spentAt = `${today.slice(0, 8)}${String(day).padStart(2, '0')}`
    const id = `demo-personal-${descripcion}`
    out.push({
      id,
      group_id: GROUP.id,
      bucket_id: null,
      category_id: catIndex,
      description: descripcion,
      amount_cents: amount,
      currency: 'ARS',
      fx_rate: 1,
      paid_by: duenio,
      spent_at: spentAt,
      split_mode: 'percent',
      notes: null,
      source: 'app',
      kind: 'personal',
      receipt_path: null,
      recurring_id: null,
      client_key: id,
      created_by: duenio,
      created_at: `${spentAt}T12:00:00Z`,
      updated_at: `${spentAt}T12:00:00Z`,
      deleted_at: null,
      // Una sola parte, del duenio, por el total: la misma forma que exige la base.
      shares: [{ expense_id: id, user_id: duenio, share_cents: amount, weight: 100 }],
    })
  }

  return out.sort((a, b) => b.spent_at.localeCompare(a.spent_at))
}

function buildRecurring(): RecurringRule[] {
  const today = todayISO()
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  const next = `${y}-${String(m).padStart(2, '0')}-05` >= today
    ? `${y}-${String(m).padStart(2, '0')}-05`
    : advance(`${y}-${String(m).padStart(2, '0')}-05`, {
        frequency: 'monthly',
        interval_count: 1,
        day_of_month: 5,
        day_of_week: null,
      })

  return [
    {
      id: 'demo-rec-1',
      group_id: GROUP.id,
      description: 'Alquiler',
      amount_cents: 480_000_00,
      currency: 'ARS',
      category_id: 'cat-2',
      paid_by: YO,
      split_mode: 'percent',
      split_config: { [YO]: 60, [ELLA]: 40 },
      frequency: 'monthly',
      interval_count: 1,
      day_of_month: 5,
      day_of_week: null,
      starts_on: '2026-01-05',
      ends_on: null,
      installments: null,
      next_run_on: next,
      is_active: true,
      created_by: YO,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      // Compra en cuotas: arranco 4 meses atras, van 5 de 12.
      id: 'demo-rec-3',
      group_id: GROUP.id,
      description: 'Heladera',
      amount_cents: 78_500_00,
      currency: 'ARS',
      category_id: 'cat-2',
      paid_by: YO,
      split_mode: 'equal',
      split_config: { [YO]: 1, [ELLA]: 1 },
      frequency: 'monthly',
      interval_count: 1,
      day_of_month: 15,
      day_of_week: null,
      starts_on: `${m > 4 ? y : y - 1}-${String(m > 4 ? m - 4 : m + 8).padStart(2, '0')}-15`,
      ends_on: null,
      installments: 12,
      next_run_on: `${y}-${String(m).padStart(2, '0')}-15`,
      is_active: true,
      created_by: YO,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'demo-rec-2',
      group_id: GROUP.id,
      description: 'Netflix',
      amount_cents: 12_400_00,
      currency: 'ARS',
      category_id: 'cat-6',
      paid_by: ELLA,
      split_mode: 'equal',
      split_config: { [YO]: 1, [ELLA]: 1 },
      frequency: 'monthly',
      interval_count: 1,
      day_of_month: 20,
      day_of_week: null,
      starts_on: '2026-01-20',
      ends_on: null,
      installments: null,
      next_run_on: `${y}-${String(m).padStart(2, '0')}-20`,
      is_active: true,
      created_by: ELLA,
      created_at: '2026-01-01T00:00:00Z',
    },
  ]
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const [expenses, setExpenses] = useState<Expense[]>(buildExpenses)
  const [settlements, setSettlements] = useState<Settlement[]>([
    {
      id: 'demo-set-1',
      group_id: GROUP.id,
      from_user: ELLA,
      to_user: YO,
      amount_cents: 84_300_00,
      currency: 'ARS',
      method: 'Transferencia',
      settled_at: '2026-07-31',
      note: 'Cierre de julio',
      client_key: 'demo-set-1',
      created_by: ELLA,
      created_at: '2026-07-31T20:00:00Z',
      deleted_at: null,
    },
  ])
  const [recurring, setRecurring] = useState<RecurringRule[]>(buildRecurring)
  // Un sueldo con un aumento en el medio, para que el historial se vea andando.
  const [salaries, setSalaries] = useState<Salary[]>(() => {
    const y = Number(todayISO().slice(0, 4))
    return [
      { ...PLANTILLA_SUELDO, id: 'demo-sal-2', amount_cents: 2_400_000_00, starts_on: `${y}-08-01` },
      { ...PLANTILLA_SUELDO, id: 'demo-sal-1', amount_cents: 2_000_000_00, starts_on: `${y}-01-01` },
    ]
  })
  const [incomes, setIncomes] = useState<Income[]>(() => {
    const hoy = todayISO()
    return [
      {
        id: 'demo-inc-1',
        group_id: GROUP.id,
        user_id: YO,
        description: 'Freelance',
        amount_cents: 300_000_00,
        currency: 'ARS',
        received_on: `${hoy.slice(0, 8)}01`,
        client_key: 'demo-inc-1',
        created_at: `${hoy}T10:00:00Z`,
        updated_at: `${hoy}T10:00:00Z`,
        deleted_at: null,
      },
    ]
  })
  const [members, setMembers] = useState<GroupMember[]>(MEMBERS)
  const [categories, setCategories] = useState<Category[]>(CATEGORIES)
  const [error, setError] = useState<string | null>('Modo demo · datos de ejemplo')

  // El aviso se va solo: no es un error, es una aclaracion de una vez.
  useEffect(() => {
    const timer = window.setTimeout(() => setError(null), 5000)
    return () => window.clearTimeout(timer)
  }, [])

  const memberIds = useMemo(() => members.map((m) => m.user_id), [members])
  const netByMember = useMemo(
    () => computeNetBalances(memberIds, expenses, settlements),
    [memberIds, expenses, settlements],
  )
  const balance = useMemo(() => summarize(netByMember, YO), [netByMember])

  function materialize(input: NewExpenseInput, id: string): Expense {
    const lines = splitAmount(input.amountCents, input.splitMode, input.weights)
    return {
      id,
      group_id: GROUP.id,
      bucket_id: input.bucketId ?? null,
      category_id: input.categoryId,
      description: input.description,
      amount_cents: input.amountCents,
      currency: input.currency,
      fx_rate: input.fxRate ?? 1,
      paid_by: input.paidBy,
      spent_at: input.spentAt,
      split_mode: input.splitMode,
      notes: input.notes ?? null,
      source: input.source ?? 'app',
      kind: input.kind ?? 'expense',
      receipt_path: null,
      recurring_id: null,
      client_key: id,
      created_by: YO,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
      shares: lines.map((l) => ({
        expense_id: id,
        user_id: l.userId,
        share_cents: l.shareCents,
        weight: l.weight,
      })),
    }
  }

  const notAvailable = async () => {
    setError('En modo demo esto no hace nada. Conectá Supabase para usarlo de verdad.')
  }

  const value: AppValue = {
    status: 'ready',
    session: { user: { id: YO } } as AppValue['session'],
    me: { id: YO, display_name: 'Seba', avatar_url: null },
    group: GROUP,
    groups: [GROUP],
    members,
    categories,
    buckets: [],
    expenses,
    settlements,
    recurring,
    salaries,
    incomes,
    queued: 0,
    online: true,
    error,
    balance,
    netByMember,

    memberName: (id) => members.find((m) => m.user_id === id)?.profile?.display_name ?? 'Alguien',
    categoryById: (id) => (id ? categories.find((c) => c.id === id) : undefined),

    refresh: async () => undefined,
    selectGroup: () => undefined,
    createGroup: notAvailable,
    joinGroup: notAvailable,
    createInvite: async () => 'DEMO01',

    // Sueldo e ingresos: en el demo viven en memoria como todo lo demás.
    saveSalary: async ({ amountCents, startsOn }) => {
      const desde = `${startsOn.slice(0, 7)}-01`
      setSalaries((list) => [
        { ...PLANTILLA_SUELDO, id: `demo-sal-${desde}`, amount_cents: amountCents, starts_on: desde },
        ...list.filter((s) => s.starts_on !== desde),
      ])
    },
    deleteSalary: async (id) => {
      setSalaries((list) => list.filter((s) => s.id !== id))
    },
    addIncome: async ({ description, amountCents, receivedOn }) => {
      const id = `demo-inc-${Date.now()}`
      setIncomes((list) => [
        {
          id,
          group_id: GROUP.id,
          user_id: YO,
          description,
          amount_cents: amountCents,
          currency: GROUP.currency,
          received_on: receivedOn,
          client_key: id,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          deleted_at: null,
        },
        ...list,
      ])
    },
    deleteIncome: async (id) => {
      setIncomes((list) => list.filter((i) => i.id !== id))
    },

    addExpense: async (input) => {
      setExpenses((list) =>
        [materialize(input, `demo-exp-${Date.now()}`), ...list].sort((a, b) =>
          b.spent_at.localeCompare(a.spent_at),
        ),
      )
    },
    updateExpense: async (id, input) => {
      setExpenses((list) => list.map((e) => (e.id === id ? { ...materialize(input, id), created_at: e.created_at } : e)))
    },
    deleteExpense: async (id) => {
      setExpenses((list) => list.map((e) => (e.id === id ? { ...e, deleted_at: new Date().toISOString() } : e)))
    },
    settleUp: async ({ fromUser, toUser, amountCents, settledAt, method, note }) => {
      const id = `demo-set-${Date.now()}`
      setSettlements((list) => [
        {
          id,
          group_id: GROUP.id,
          from_user: fromUser,
          to_user: toUser,
          amount_cents: amountCents,
          currency: GROUP.currency,
          method: method ?? null,
          settled_at: settledAt,
          note: note ?? null,
          client_key: id,
          created_by: YO,
          created_at: new Date().toISOString(),
          deleted_at: null,
        },
        ...list,
      ])
    },
    saveDefaultSplit: async (bps) => {
      setMembers((list) => list.map((m) => ({ ...m, default_share_bps: bps ? (bps[m.user_id] ?? null) : null })))
    },
    addCategory: async (name, emoji) => {
      const nueva: Category = {
        id: `cat-nueva-${Date.now()}`,
        group_id: GROUP.id,
        name,
        emoji,
        color: '#8A93A6',
        sort_order: categories.length,
        is_archived: false,
      }
      setCategories((list) => [...list, nueva])
      return nueva
    },
    updateCategory: async (id, cambios) => {
      setCategories((list) => list.map((c) => (c.id === id ? { ...c, ...cambios } : c)))
    },
    saveRecurring: async (rule) => {
      setRecurring((list) =>
        rule.id
          ? list.map((r) => (r.id === rule.id ? { ...r, ...rule } : r))
          : [...list, { ...(rule as RecurringRule), id: `demo-rec-${list.length + 1}`, group_id: GROUP.id }],
      )
    },
    deleteRecurring: async (id) => {
      setRecurring((list) => list.filter((r) => r.id !== id))
    },
    signOut: notAvailable,
    dismissError: () => setError(null),
  }

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}
