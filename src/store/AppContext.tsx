import type { Session } from '@supabase/supabase-js'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { computeNetBalances, summarize, type BalanceSummary } from '../lib/balance'
import { avisarDelGasto } from '../lib/push'
import {
  advance,
  occurrenceNumber,
  pendingRuns,
  recurringClientKey,
  todayISO,
  withInstallmentLabel,
} from '../lib/recurring'
import { splitAmount, type SplitMode, type SplitWeight } from '../lib/split'
import {
  dequeue,
  enqueue,
  readOutbox,
  readPref,
  readSnapshot,
  writePref,
  writeSnapshot,
  type OutboxItem,
} from '../lib/storage'
import { friendlyError, isNetworkError, isSupabaseConfigured, supabase } from '../lib/supabase'
import type {
  Bucket,
  Category,
  DateOnly,
  Expense,
  ExpenseKind,
  ExpenseSource,
  Group,
  GroupMember,
  Income,
  Profile,
  RecurringRule,
  Salary,
  Settlement,
  UUID,
} from '../lib/types'

type Status = 'booting' | 'unconfigured' | 'signed-out' | 'no-group' | 'ready'

interface GroupData {
  members: GroupMember[]
  categories: Category[]
  buckets: Bucket[]
  expenses: Expense[]
  settlements: Settlement[]
  recurring: RecurringRule[]
  /** Solo los propios: la policy no manda los del otro. Ver 0004_cuenta.sql. */
  salaries: Salary[]
  incomes: Income[]
}

const EMPTY: GroupData = {
  members: [],
  categories: [],
  buckets: [],
  expenses: [],
  settlements: [],
  recurring: [],
  salaries: [],
  incomes: [],
}

export interface NewExpenseInput {
  description: string
  amountCents: number
  currency: string
  fxRate?: number
  paidBy: UUID
  spentAt: DateOnly
  categoryId: UUID | null
  bucketId?: UUID | null
  splitMode: SplitMode
  weights: SplitWeight[]
  notes?: string | null
  source?: ExpenseSource
  /** 'loan' mueve el balance pero no cuenta como consumo. Por defecto 'expense'. */
  kind?: ExpenseKind
  recurringId?: UUID | null
}

export interface AppValue extends GroupData {
  status: Status
  session: Session | null
  me: Profile | null
  group: Group | null
  groups: Group[]
  /** Numero de operaciones esperando red. */
  queued: number
  online: boolean
  error: string | null
  balance: BalanceSummary
  netByMember: Map<UUID, number>

  memberName: (id: UUID) => string
  categoryById: (id: UUID | null) => Category | undefined

  refresh: () => Promise<void>
  selectGroup: (id: UUID) => void
  createGroup: (name: string, currency: string) => Promise<void>
  joinGroup: (code: string) => Promise<void>
  createInvite: () => Promise<string>
  addExpense: (input: NewExpenseInput) => Promise<void>
  updateExpense: (id: UUID, input: NewExpenseInput) => Promise<void>
  deleteExpense: (id: UUID) => Promise<void>
  settleUp: (args: {
    fromUser: UUID
    toUser: UUID
    amountCents: number
    settledAt: DateOnly
    method?: string | null
    note?: string | null
  }) => Promise<void>
  saveDefaultSplit: (bps: Record<UUID, number> | null) => Promise<void>
  /** Devuelve la categoría creada, para poder elegirla ahí mismo. */
  addCategory: (name: string, emoji: string) => Promise<Category>
  /**
   * Renombrar, cambiar el emoji o archivar. No hay borrar: una categoría
   * borrada deja sus gastos sin categoría, que es justo el problema que esto
   * viene a resolver.
   */
  updateCategory: (id: UUID, cambios: Partial<Pick<Category, 'name' | 'emoji' | 'is_archived'>>) => Promise<void>
  /** Guarda el sueldo vigente desde ese mes. Si ya hay uno de ese mes, lo corrige. */
  saveSalary: (args: { amountCents: number; startsOn: DateOnly }) => Promise<void>
  deleteSalary: (id: UUID) => Promise<void>
  addIncome: (args: { description: string; amountCents: number; receivedOn: DateOnly }) => Promise<void>
  deleteIncome: (id: UUID) => Promise<void>
  saveRecurring: (rule: Partial<RecurringRule> & { id?: UUID }) => Promise<void>
  deleteRecurring: (id: UUID) => Promise<void>
  signOut: () => Promise<void>
  dismissError: () => void
}

/** Exportado para que el modo demo pueda proveer el mismo contrato sin red. */
export const AppCtx = createContext<AppValue | null>(null)

export function useApp(): AppValue {
  const ctx = useContext(AppCtx)
  if (!ctx) throw new Error('useApp fuera del AppProvider')
  return ctx
}

const EXPENSE_SELECT = '*, shares:expense_shares(*)'

export function AppProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(isSupabaseConfigured ? 'booting' : 'unconfigured')
  const [session, setSession] = useState<Session | null>(null)
  const [me, setMe] = useState<Profile | null>(null)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupId, setGroupId] = useState<UUID | null>(readPref<UUID | null>('groupId', null))
  const [data, setData] = useState<GroupData>(EMPTY)
  /** Gastos y pagos creados sin red: se muestran ya mismo y viajan cuando se puede. */
  const [pendingExpenses, setPendingExpenses] = useState<Expense[]>(pendingFromOutbox)
  const [pendingSettlements, setPendingSettlements] = useState<Settlement[]>([])
  const [queued, setQueued] = useState(() => readOutbox().length)
  const [online, setOnline] = useState(() => navigator.onLine)
  const [error, setError] = useState<string | null>(null)

  const refreshTimer = useRef<number | null>(null)
  const recurringDone = useRef<string | null>(null)

  const group = useMemo(() => groups.find((g) => g.id === groupId) ?? null, [groups, groupId])

  // ------------------------------------------------------------- sesion

  useEffect(() => {
    if (!isSupabaseConfigured) return

    supabase.auth.getSession().then(({ data: d }) => {
      setSession(d.session)
      if (!d.session) setStatus('signed-out')
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      if (!next) {
        setStatus('signed-out')
        setGroups([])
        setData(EMPTY)
        setMe(null)
      }
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    function handle() {
      setOnline(navigator.onLine)
    }
    window.addEventListener('online', handle)
    window.addEventListener('offline', handle)
    return () => {
      window.removeEventListener('online', handle)
      window.removeEventListener('offline', handle)
    }
  }, [])

  // ------------------------------------------------------------ carga

  const loadGroups = useCallback(async () => {
    // RLS ya filtra: solo vuelven los grupos donde soy miembro.
    const [{ data: gs, error: gErr }, { data: profile }] = await Promise.all([
      supabase.from('groups').select('*').order('created_at'),
      supabase.from('profiles').select('*').eq('id', session?.user.id ?? '').maybeSingle(),
    ])
    if (gErr) throw gErr

    setMe((profile as Profile | null) ?? null)
    const list = (gs ?? []) as Group[]
    setGroups(list)

    if (list.length === 0) {
      setStatus('no-group')
      return
    }
    const valid = list.find((g) => g.id === groupId) ?? list[0]!
    if (valid.id !== groupId) {
      setGroupId(valid.id)
      writePref('groupId', valid.id)
    }
  }, [session?.user.id, groupId])

  const loadGroupData = useCallback(async (id: UUID) => {
const [members, categories, buckets, expenses, settlements, recurring, salaries, incomes] = await Promise.all([
      supabase.from('group_members').select('*, profile:profiles(*)').eq('group_id', id),
      supabase.from('categories').select('*').eq('group_id', id).order('sort_order'),
      supabase.from('buckets').select('*').eq('group_id', id).order('created_at', { ascending: false }),
      supabase.from('expenses').select(EXPENSE_SELECT).eq('group_id', id).order('spent_at', { ascending: false }),
      supabase.from('settlements').select('*').eq('group_id', id).order('settled_at', { ascending: false }),
      supabase.from('recurring_rules').select('*').eq('group_id', id).order('next_run_on'),
      // Sueldos e ingresos no se filtran por usuario aca: la policy ya devuelve
      // solo los propios. Pedir "los mios" ademas seria decir dos veces lo
      // mismo, y el dia que una de las dos se olvide, la que manda es la base.
      supabase.from('salaries').select('*').eq('group_id', id).order('starts_on', { ascending: false }),
      supabase.from('incomes').select('*').eq('group_id', id).order('received_on', { ascending: false }),
    ])

    const firstError = [members, categories, buckets, expenses, settlements, recurring, salaries, incomes].find(
      (r) => r.error,
    )?.error
    if (firstError) throw firstError

    const next: GroupData = {
      members: (members.data ?? []) as GroupMember[],
      categories: (categories.data ?? []) as Category[],
      buckets: (buckets.data ?? []) as Bucket[],
      expenses: (expenses.data ?? []) as Expense[],
      settlements: (settlements.data ?? []) as Settlement[],
      recurring: (recurring.data ?? []) as RecurringRule[],
      salaries: (salaries.data ?? []) as Salary[],
      incomes: (incomes.data ?? []) as Income[],
    }
    setData(next)
    writeSnapshot(id, next)
    return next
  }, [])

  const refresh = useCallback(async () => {
    if (!session) return
    try {
      await loadGroups()
      if (groupId) {
        await loadGroupData(groupId)
        setStatus('ready')
      }
    } catch (e) {
      // Sin red seguimos con lo que hay en el cache local: la app no se cae.
      setError(friendlyError(e))
    }
  }, [session, groupId, loadGroups, loadGroupData])

  // Arranque: primero el cache (render instantaneo), despues la red.
  useEffect(() => {
    if (!session) return
    if (groupId) {
      const cached = readSnapshot<GroupData>(groupId)
      if (cached) {
        setData(cached)
        setStatus('ready')
      }
    }
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, groupId])

  // ---------------------------------------------------------- realtime

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current)
    // Un gasto dispara varios eventos (gasto + partes): agrupamos en una sola recarga.
    refreshTimer.current = window.setTimeout(() => {
      if (groupId) void loadGroupData(groupId).catch(() => undefined)
    }, 250)
  }, [groupId, loadGroupData])

  useEffect(() => {
    if (!session || !groupId) return

    const channel = supabase.channel(`grupo:${groupId}`)
    // salaries e incomes van aca para el que tiene la app en el celular y en la
    // compu; la RLS se aplica por suscriptor, asi que el otro no recibe nada.
    const tables = [
      'expenses',
      'settlements',
      'categories',
      'buckets',
      'recurring_rules',
      'group_members',
      'salaries',
      'incomes',
    ]
    for (const table of tables) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `group_id=eq.${groupId}` },
        scheduleRefresh,
      )
    }
    channel.subscribe()

    return () => {
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [session, groupId, scheduleRefresh])

  // Volver a la app despues de un rato: la conexion realtime pudo haberse cortado.
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [refresh])

  // ------------------------------------------------------------ outbox

  const flushOutbox = useCallback(async () => {
    if (!navigator.onLine || !session) return
    const items = readOutbox()
    if (items.length === 0) return

    let changed = false
    for (const item of items) {
      try {
        const { data: rpcData, error: rpcError } = await supabase.rpc(rpcNameFor(item), item.args)
        if (rpcError) throw rpcError
        dequeue(item.id)
        changed = true

        // El aviso sale de aca y no de addExpense porque este es el unico punto
        // donde el gasto llego DE VERDAD al servidor. Uno cargado sin señal
        // avisa cuando vuelve la conexion, no antes.
        //
        // Sin await: si el aviso tarda o falla, el gasto ya esta guardado y la
        // pantalla no tiene por que esperarlo.
        if (item.kind === 'create_expense' && typeof rpcData === 'string') {
          void avisarDelGasto(rpcData)
        }
      } catch (e) {
        // Un error de red se reintenta solo. Un rechazo del servidor no: quedaria
        // reintentando para siempre, asi que se saca de la cola y se avisa.
        if (!isNetworkError(e)) {
          dequeue(item.id)
          setError(`No se pudo guardar "${describeItem(item)}": ${friendlyError(e)}`)
          changed = true
        }
        break
      }
    }

    const remaining = readOutbox()
    setQueued(remaining.length)
    if (changed) {
      // Solo se descarta lo que ya salio. Lo que sigue en la cola tiene que
      // seguir viendose, o el gasto que cargaste sin señal desaparece de la lista.
      const stillQueued = new Set(remaining.map((i) => i.id))
      setPendingExpenses((p) => p.filter((e) => stillQueued.has(e.client_key)))
      setPendingSettlements((p) => p.filter((s) => stillQueued.has(s.client_key)))
      if (groupId) await loadGroupData(groupId).catch(() => undefined)
    }
  }, [session, groupId, loadGroupData])

  useEffect(() => {
    void flushOutbox()
    const onOnline = () => void flushOutbox()
    window.addEventListener('online', onOnline)
    const timer = window.setInterval(() => void flushOutbox(), 30_000)
    return () => {
      window.removeEventListener('online', onOnline)
      window.clearInterval(timer)
    }
  }, [flushOutbox])

  // ------------------------------------------------------- recurrentes

  const runRecurring = useCallback(
    async (id: UUID, rules: RecurringRule[], members: GroupMember[]) => {
      const today = todayISO()
      for (const rule of rules) {
        const runs = pendingRuns(rule, today)
        if (runs.length === 0) continue

        for (const runDate of runs) {
          const weights: SplitWeight[] = members.map((m) => ({
            userId: m.user_id,
            weight: rule.split_config?.[m.user_id] ?? 1,
          }))
          const lines = splitAmount(rule.amount_cents, rule.split_mode, weights)

          // Una compra en cuotas se anota como "Heladera (3/6)": mirando la lista
          // se ve en cuantas van sin tener que abrir nada.
          const numero = rule.installments ? occurrenceNumber(rule.starts_on, rule, runDate) : null
          const descripcion =
            numero && rule.installments
              ? withInstallmentLabel(rule.description, numero, rule.installments)
              : rule.description

          const { error: rpcError } = await supabase.rpc('api_create_expense', {
            p_group_id: id,
            p_description: descripcion,
            p_amount_cents: rule.amount_cents,
            p_currency: rule.currency,
            p_paid_by: rule.paid_by,
            p_spent_at: runDate,
            p_split_mode: rule.split_mode,
            p_shares: lines.map((l) => ({ user_id: l.userId, share_cents: l.shareCents, weight: l.weight })),
            p_client_key: recurringClientKey(rule.id, runDate),
            p_category_id: rule.category_id,
            p_source: 'recurring',
            p_recurring_id: rule.id,
          })
          if (rpcError) throw rpcError
        }

        const last = runs[runs.length - 1]!
        await supabase
          .from('recurring_rules')
          .update({ next_run_on: advance(last, rule) })
          .eq('id', rule.id)
      }
    },
    [],
  )

  useEffect(() => {
    if (status !== 'ready' || !groupId || !online) return
    if (recurringDone.current === groupId) return
    if (data.recurring.length === 0 || data.members.length === 0) return

    recurringDone.current = groupId
    void runRecurring(groupId, data.recurring, data.members)
      .then(() => loadGroupData(groupId))
      .catch((e) => setError(friendlyError(e)))
  }, [status, groupId, online, data.recurring, data.members, runRecurring, loadGroupData])

  // ------------------------------------------------------------ acciones

  const submit = useCallback(
    async (item: OutboxItem, optimistic?: { expense?: Expense; settlement?: Settlement }) => {
      if (optimistic?.expense) setPendingExpenses((p) => [optimistic.expense!, ...p])
      if (optimistic?.settlement) setPendingSettlements((p) => [optimistic.settlement!, ...p])

      enqueue(item)
      setQueued(readOutbox().length)
      await flushOutbox()
    },
    [flushOutbox],
  )

  const buildExpensePayload = useCallback(
    (input: NewExpenseInput, clientKey: string) => {
      const lines = splitAmount(input.amountCents, input.splitMode, input.weights)
      return {
        lines,
        args: {
          p_group_id: groupId,
          p_description: input.description,
          p_amount_cents: input.amountCents,
          p_currency: input.currency,
          p_paid_by: input.paidBy,
          p_spent_at: input.spentAt,
          p_split_mode: input.splitMode,
          p_shares: lines.map((l) => ({ user_id: l.userId, share_cents: l.shareCents, weight: l.weight })),
          p_client_key: clientKey,
          p_category_id: input.categoryId,
          p_bucket_id: input.bucketId ?? null,
          p_fx_rate: input.fxRate ?? 1,
          p_notes: input.notes ?? null,
          p_source: input.source ?? 'app',
          p_kind: input.kind ?? 'expense',
          p_recurring_id: input.recurringId ?? null,
        },
      }
    },
    [groupId],
  )

  const addExpense = useCallback(
    async (input: NewExpenseInput) => {
      if (!groupId || !session) return
      const clientKey = crypto.randomUUID()
      const { lines, args } = buildExpensePayload(input, clientKey)

      const optimistic: Expense = {
        id: clientKey,
        group_id: groupId,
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
        recurring_id: input.recurringId ?? null,
        client_key: clientKey,
        created_by: session.user.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        deleted_at: null,
        pending: true,
        shares: lines.map((l) => ({
          expense_id: clientKey,
          user_id: l.userId,
          share_cents: l.shareCents,
          weight: l.weight,
        })),
      }

      await submit(
        { id: clientKey, kind: 'create_expense', args, queuedAt: new Date().toISOString(), attempts: 0 },
        { expense: optimistic },
      )
    },
    [groupId, session, buildExpensePayload, submit],
  )

  const updateExpense = useCallback(
    async (id: UUID, input: NewExpenseInput) => {
      const lines = splitAmount(input.amountCents, input.splitMode, input.weights)
      await submit({
        id: `update:${id}`,
        kind: 'update_expense',
        args: {
          p_expense_id: id,
          p_description: input.description,
          p_amount_cents: input.amountCents,
          p_currency: input.currency,
          p_paid_by: input.paidBy,
          p_spent_at: input.spentAt,
          p_split_mode: input.splitMode,
          p_shares: lines.map((l) => ({ user_id: l.userId, share_cents: l.shareCents, weight: l.weight })),
          p_category_id: input.categoryId,
          p_bucket_id: input.bucketId ?? null,
          p_fx_rate: input.fxRate ?? 1,
          p_notes: input.notes ?? null,
          p_kind: input.kind ?? 'expense',
        },
        queuedAt: new Date().toISOString(),
        attempts: 0,
      })
    },
    [submit],
  )

  const deleteExpense = useCallback(
    async (id: UUID) => {
      setData((d) => ({
        ...d,
        expenses: d.expenses.map((e) => (e.id === id ? { ...e, deleted_at: new Date().toISOString() } : e)),
      }))
      setPendingExpenses((p) => p.filter((e) => e.id !== id))
      await submit({
        id: `delete:${id}`,
        kind: 'delete_expense',
        args: { p_expense_id: id },
        queuedAt: new Date().toISOString(),
        attempts: 0,
      })
    },
    [submit],
  )

  const settleUp = useCallback<AppValue['settleUp']>(
    async ({ fromUser, toUser, amountCents, settledAt, method, note }) => {
      if (!groupId || !group || !session) return
      const clientKey = crypto.randomUUID()

      const optimistic: Settlement = {
        id: clientKey,
        group_id: groupId,
        from_user: fromUser,
        to_user: toUser,
        amount_cents: amountCents,
        currency: group.currency,
        method: method ?? null,
        settled_at: settledAt,
        note: note ?? null,
        client_key: clientKey,
        created_by: session.user.id,
        created_at: new Date().toISOString(),
        deleted_at: null,
      }

      await submit(
        {
          id: clientKey,
          kind: 'settle_up',
          args: {
            p_group_id: groupId,
            p_from_user: fromUser,
            p_to_user: toUser,
            p_amount_cents: amountCents,
            p_currency: group.currency,
            p_client_key: clientKey,
            p_settled_at: settledAt,
            p_method: method ?? null,
            p_note: note ?? null,
          },
          queuedAt: new Date().toISOString(),
          attempts: 0,
        },
        { settlement: optimistic },
      )
    },
    [groupId, group, session, submit],
  )

  const createGroup = useCallback(
    async (name: string, currency: string) => {
      const { data: id, error: e } = await supabase.rpc('api_create_group', { p_name: name, p_currency: currency })
      if (e) throw new Error(friendlyError(e))
      setGroupId(id as UUID)
      writePref('groupId', id)
      await refresh()
    },
    [refresh],
  )

  const joinGroup = useCallback(
    async (code: string) => {
      const { data: id, error: e } = await supabase.rpc('api_join_group', { p_code: code })
      if (e) throw new Error(friendlyError(e))
      setGroupId(id as UUID)
      writePref('groupId', id)
      await refresh()
    },
    [refresh],
  )

  const createInvite = useCallback(async () => {
    if (!groupId) throw new Error('No hay grupo activo.')
    const { data: code, error: e } = await supabase.rpc('api_create_invite', { p_group_id: groupId })
    if (e) throw new Error(friendlyError(e))
    return code as string
  }, [groupId])

  const saveDefaultSplit = useCallback(
    async (bps: Record<UUID, number> | null) => {
      if (!groupId) return
      for (const m of data.members) {
        const value = bps ? (bps[m.user_id] ?? null) : null
        const { error: e } = await supabase
          .from('group_members')
          .update({ default_share_bps: value })
          .eq('group_id', groupId)
          .eq('user_id', m.user_id)
        if (e) throw new Error(friendlyError(e))
      }
      await loadGroupData(groupId)
    },
    [groupId, data.members, loadGroupData],
  )

  const addCategory = useCallback(
    async (name: string, emoji: string): Promise<Category> => {
      if (!groupId) throw new Error('No hay grupo elegido.')
      const { data: creada, error: e } = await supabase
        .from('categories')
        .insert({ group_id: groupId, name, emoji, sort_order: data.categories.length })
        .select()
        .single()
      if (e) throw new Error(friendlyError(e))
      await loadGroupData(groupId)
      return creada as Category
    },
    [groupId, data.categories.length, loadGroupData],
  )

  const updateCategory = useCallback(
    async (id: UUID, cambios: Partial<Pick<Category, 'name' | 'emoji' | 'is_archived'>>) => {
      if (!groupId) return
      const { error: e } = await supabase.from('categories').update(cambios).eq('id', id)
      if (e) throw new Error(friendlyError(e))
      await loadGroupData(groupId)
    },
    [groupId, loadGroupData],
  )

  /**
   * El sueldo vigente desde ese mes.
   *
   * Upsert por (grupo, usuario, mes): volver a guardar el mismo mes CORRIGE ese
   * período, y guardar un mes nuevo AGREGA sin tocar los anteriores. Son las dos
   * cosas que hay que poder hacer —"me aumentaron" y "me equivoqué al
   * cargarlo"— y salen de la misma llamada.
   */
  const saveSalary = useCallback(
    async ({ amountCents, startsOn }: { amountCents: number; startsOn: DateOnly }) => {
      if (!groupId || !session) return
      const { error: e } = await supabase.from('salaries').upsert(
        {
          group_id: groupId,
          user_id: session.user.id,
          amount_cents: amountCents,
          currency: group?.currency ?? 'ARS',
          // Día 1 siempre: la vigencia es mensual y la base lo exige.
          starts_on: `${startsOn.slice(0, 7)}-01`,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'group_id,user_id,starts_on' },
      )
      if (e) throw new Error(friendlyError(e))
      await loadGroupData(groupId)
    },
    [groupId, session, group?.currency, loadGroupData],
  )

  const deleteSalary = useCallback(
    async (id: UUID) => {
      if (!groupId) return
      const { error: e } = await supabase.from('salaries').delete().eq('id', id)
      if (e) throw new Error(friendlyError(e))
      await loadGroupData(groupId)
    },
    [groupId, loadGroupData],
  )

  const addIncome = useCallback(
    async ({
      description,
      amountCents,
      receivedOn,
    }: {
      description: string
      amountCents: number
      receivedOn: DateOnly
    }) => {
      if (!groupId || !session) return
      const { error: e } = await supabase.from('incomes').insert({
        group_id: groupId,
        user_id: session.user.id,
        description,
        amount_cents: amountCents,
        currency: group?.currency ?? 'ARS',
        received_on: receivedOn,
        client_key: crypto.randomUUID(),
      })
      if (e) throw new Error(friendlyError(e))
      await loadGroupData(groupId)
    },
    [groupId, session, group?.currency, loadGroupData],
  )

  /** Borrado real y no suave: un ingreso mal cargado no le interesa a nadie más. */
  const deleteIncome = useCallback(
    async (id: UUID) => {
      if (!groupId) return
      const { error: e } = await supabase.from('incomes').delete().eq('id', id)
      if (e) throw new Error(friendlyError(e))
      await loadGroupData(groupId)
    },
    [groupId, loadGroupData],
  )

  const saveRecurring = useCallback(
    async (rule: Partial<RecurringRule> & { id?: UUID }) => {
      if (!groupId || !session) return
      const { id, ...fields } = rule
      const payload = { ...fields, group_id: groupId, created_by: session.user.id }
      const { error: e } = id
        ? await supabase.from('recurring_rules').update(fields).eq('id', id)
        : await supabase.from('recurring_rules').insert(payload)
      if (e) throw new Error(friendlyError(e))
      recurringDone.current = null
      await loadGroupData(groupId)
    },
    [groupId, session, loadGroupData],
  )

  const deleteRecurring = useCallback(
    async (id: UUID) => {
      const { error: e } = await supabase.from('recurring_rules').delete().eq('id', id)
      if (e) throw new Error(friendlyError(e))
      if (groupId) await loadGroupData(groupId)
    },
    [groupId, loadGroupData],
  )

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    setGroupId(null)
    writePref('groupId', null)
  }, [])

  const selectGroup = useCallback((id: UUID) => {
    setGroupId(id)
    writePref('groupId', id)
    recurringDone.current = null
  }, [])

  // ------------------------------------------------------------ derivados

  // Lo pendiente se muestra junto a lo confirmado, pero nunca duplicado: cuando el
  // servidor devuelve la fila con el mismo client_key, la version optimista se cae.
  const expenses = useMemo(() => {
    const known = new Set(data.expenses.map((e) => e.client_key))
    const extra = pendingExpenses.filter((e) => !known.has(e.client_key))
    return [...extra, ...data.expenses].sort((a, b) =>
      a.spent_at === b.spent_at ? b.created_at.localeCompare(a.created_at) : b.spent_at.localeCompare(a.spent_at),
    )
  }, [data.expenses, pendingExpenses])

  const settlements = useMemo(() => {
    const known = new Set(data.settlements.map((s) => s.client_key))
    return [...pendingSettlements.filter((s) => !known.has(s.client_key)), ...data.settlements]
  }, [data.settlements, pendingSettlements])

  const memberIds = useMemo(() => data.members.map((m) => m.user_id), [data.members])

  const netByMember = useMemo(
    () => computeNetBalances(memberIds, expenses, settlements),
    [memberIds, expenses, settlements],
  )

  const balance = useMemo(
    () => summarize(netByMember, session?.user.id ?? ''),
    [netByMember, session?.user.id],
  )

  const memberName = useCallback(
    (id: UUID) => data.members.find((m) => m.user_id === id)?.profile?.display_name ?? 'Alguien',
    [data.members],
  )

  const categoryById = useCallback(
    (id: UUID | null) => (id ? data.categories.find((c) => c.id === id) : undefined),
    [data.categories],
  )

  const value: AppValue = {
    ...data,
    expenses,
    settlements,
    status,
    session,
    me,
    group,
    groups,
    queued,
    online,
    error,
    balance,
    netByMember,
    memberName,
    categoryById,
    refresh,
    selectGroup,
    createGroup,
    joinGroup,
    createInvite,
    addExpense,
    updateExpense,
    deleteExpense,
    settleUp,
    saveDefaultSplit,
    addCategory,
    updateCategory,
    saveSalary,
    deleteSalary,
    addIncome,
    deleteIncome,
    saveRecurring,
    deleteRecurring,
    signOut,
    dismissError: () => setError(null),
  }

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}

/**
 * Rearma los gastos que quedaron en la cola de una sesion anterior.
 *
 * Sin esto, anotar un gasto sin señal y cerrar la app lo hace desaparecer de la
 * lista hasta que vuelva la conexion: sigue guardado y termina llegando, pero
 * mientras tanto parece que se perdio, que es exactamente lo que no puede pasar.
 */
function pendingFromOutbox(): Expense[] {
  const now = new Date().toISOString()

  return readOutbox()
    .filter((item) => item.kind === 'create_expense')
    .map((item) => {
      const a: Record<string, unknown> = item.args
      const shares = (a['p_shares'] as { user_id: string; share_cents: number; weight: number }[]) ?? []
      return {
        id: item.id,
        group_id: String(a['p_group_id'] ?? ''),
        bucket_id: (a['p_bucket_id'] as string | null) ?? null,
        category_id: (a['p_category_id'] as string | null) ?? null,
        description: String(a['p_description'] ?? ''),
        amount_cents: Number(a['p_amount_cents'] ?? 0),
        currency: String(a['p_currency'] ?? 'ARS'),
        fx_rate: Number(a['p_fx_rate'] ?? 1),
        paid_by: String(a['p_paid_by'] ?? ''),
        spent_at: String(a['p_spent_at'] ?? ''),
        split_mode: a['p_split_mode'] as Expense['split_mode'],
        notes: (a['p_notes'] as string | null) ?? null,
        source: (a['p_source'] as Expense['source']) ?? 'app',
        kind: (a['p_kind'] as Expense['kind']) ?? 'expense',
        receipt_path: null,
        recurring_id: (a['p_recurring_id'] as string | null) ?? null,
        client_key: item.id,
        created_by: String(a['p_paid_by'] ?? ''),
        created_at: item.queuedAt || now,
        updated_at: item.queuedAt || now,
        deleted_at: null,
        pending: true,
        shares: shares.map((sh) => ({
          expense_id: item.id,
          user_id: sh.user_id,
          share_cents: sh.share_cents,
          weight: sh.weight,
        })),
      } satisfies Expense
    })
}

function rpcNameFor(item: OutboxItem): string {
  switch (item.kind) {
    case 'create_expense':
      return 'api_create_expense'
    case 'update_expense':
      return 'api_update_expense'
    case 'delete_expense':
      return 'api_delete_expense'
    case 'settle_up':
      return 'api_settle_up'
  }
}

function describeItem(item: OutboxItem): string {
  const description = item.args['p_description']
  if (typeof description === 'string') return description
  return item.kind === 'settle_up' ? 'el pago' : 'el cambio'
}
