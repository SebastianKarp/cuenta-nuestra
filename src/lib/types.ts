import type { SplitMode } from './split'

export type UUID = string
/** Fecha sin hora, en formato YYYY-MM-DD. La fecha de un gasto no tiene zona horaria. */
export type DateOnly = string

export interface Profile {
  id: UUID
  display_name: string
  avatar_url: string | null
}

export interface Group {
  id: UUID
  name: string
  currency: string
  created_by: UUID
  created_at: string
}

export interface GroupMember {
  group_id: UUID
  user_id: UUID
  role: 'owner' | 'member'
  /** Reparto por defecto en basis points (6500 = 65%). null = partes iguales. */
  default_share_bps: number | null
  joined_at: string
  profile?: Profile
}

export interface Category {
  id: UUID
  group_id: UUID | null
  name: string
  emoji: string
  color: string
  sort_order: number
  is_archived: boolean
}

/** Seccion especial: vacaciones, mudanza, un regalo grande. */
export interface Bucket {
  id: UUID
  group_id: UUID
  name: string
  emoji: string
  starts_on: DateOnly | null
  ends_on: DateOnly | null
  budget_cents: number | null
  currency: string | null
  closed_at: string | null
}

export type ExpenseSource = 'app' | 'whatsapp' | 'telegram' | 'recurring' | 'import'

/**
 * 'expense'  es plata que se fue: consumo compartido.
 * 'loan'     es plata que cambio de mano entre los dos. Mueve el balance
 *            exactamente igual, pero no es consumo, asi que no cuenta en
 *            ninguna estadistica de gasto.
 * 'personal' es plata de uno solo: el cafe, la ropa. Es el 100% de quien lo
 *            anoto, asi que aporta cero al balance compartido, y el otro NO LO
 *            RECIBE: la policy de la base no le manda la fila. Ver
 *            supabase/migrations/0003_personal.sql.
 */
export type ExpenseKind = 'expense' | 'loan' | 'personal'

export interface ExpenseShare {
  expense_id: UUID
  user_id: UUID
  share_cents: number
  weight: number
}

export interface Expense {
  id: UUID
  group_id: UUID
  bucket_id: UUID | null
  category_id: UUID | null
  description: string
  amount_cents: number
  currency: string
  /** Tipo de cambio a la moneda del grupo al momento del gasto. 1 si es la misma. */
  fx_rate: number
  paid_by: UUID
  spent_at: DateOnly
  split_mode: SplitMode
  notes: string | null
  source: ExpenseSource
  kind: ExpenseKind
  receipt_path: string | null
  recurring_id: UUID | null
  client_key: UUID
  created_by: UUID
  created_at: string
  updated_at: string
  deleted_at: string | null
  shares: ExpenseShare[]
  /** Solo en el cliente: el gasto todavia no llego al servidor. No existe en la base. */
  pending?: boolean
}

export interface Settlement {
  id: UUID
  group_id: UUID
  /** Quien puso la plata para saldar. */
  from_user: UUID
  /** Quien la recibio. */
  to_user: UUID
  amount_cents: number
  currency: string
  method: string | null
  settled_at: DateOnly
  note: string | null
  client_key: UUID
  created_by: UUID
  created_at: string
  deleted_at: string | null
}

/**
 * El sueldo, con vigencia. No se pisa: cada cambio es una fila nueva con su
 * fecha de inicio, para que corregir el sueldo de hoy no reescriba los meses
 * viejos. `starts_on` es siempre dia 1: la vigencia es mensual.
 *
 * Privado de cada uno; la policy no le manda la fila al otro.
 */
export interface Salary {
  id: UUID
  group_id: UUID
  user_id: UUID
  amount_cents: number
  currency: string
  starts_on: DateOnly
  created_at: string
  updated_at: string
}

/** Plata que entro fuera del sueldo: un freelance, el aguinaldo, una devolucion. */
export interface Income {
  id: UUID
  group_id: UUID
  user_id: UUID
  description: string
  amount_cents: number
  currency: string
  received_on: DateOnly
  client_key: UUID
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export type RecurringFrequency = 'weekly' | 'monthly' | 'yearly'

export interface RecurringRule {
  id: UUID
  group_id: UUID
  description: string
  amount_cents: number
  currency: string
  category_id: UUID | null
  paid_by: UUID
  split_mode: SplitMode
  /** { userId: peso }, con el mismo significado que en SplitMode. */
  split_config: Record<UUID, number>
  frequency: RecurringFrequency
  interval_count: number
  /** Para 'monthly': dia del mes. -1 significa "el ultimo dia". */
  day_of_month: number | null
  /** Para 'weekly': 0 = domingo. */
  day_of_week: number | null
  starts_on: DateOnly
  ends_on: DateOnly | null
  /** Compra en cuotas: cantidad total. null = indefinido. */
  installments: number | null
  next_run_on: DateOnly
  is_active: boolean
  created_by: UUID
  created_at: string
}
