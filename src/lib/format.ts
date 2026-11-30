import { parseDate, todayISO } from './recurring'
import type { DateOnly } from './types'

const LOCALE = 'es-AR'

function toDate(iso: DateOnly): Date {
  const { y, m, d } = parseDate(iso)
  return new Date(y, m - 1, d)
}

/** Corre una fecha N dias. Negativo para atras. */
export function shiftDays(iso: DateOnly, days: number): DateOnly {
  const d = toDate(iso)
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Encabezado de un grupo de gastos del mismo dia. */
export function formatDayHeading(iso: DateOnly, today = todayISO()): string {
  if (iso === today) return 'Hoy'
  if (iso === shiftDays(today, -1)) return 'Ayer'
  if (iso === shiftDays(today, -2)) return 'Anteayer'

  const sameYear = iso.slice(0, 4) === today.slice(0, 4)
  const text = new Intl.DateTimeFormat(LOCALE, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(toDate(iso))
  // Solo la primera letra: text-transform: capitalize daria "Lunes, 17 De Agosto".
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Version corta para listas densas: "2 sep". */
export function formatShortDate(iso: DateOnly): string {
  return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' }).format(toDate(iso))
}

export function formatLongDate(iso: DateOnly): string {
  return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' }).format(toDate(iso))
}

export function formatMonthTitle(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  const text = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' }).format(new Date(y!, m! - 1, 1))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function formatPercent(ratio: number, digits = 0): string {
  return new Intl.NumberFormat(LOCALE, {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(ratio)
}

/** Primer nombre, que es como se habla de la otra persona en la app. */
export function firstName(fullName: string | null | undefined): string {
  if (!fullName) return 'Alguien'
  return fullName.trim().split(/\s+/)[0] ?? fullName
}

export function initials(fullName: string | null | undefined): string {
  if (!fullName) return '?'
  const parts = fullName.trim().split(/\s+/).slice(0, 2)
  return parts.map((p) => p.charAt(0).toUpperCase()).join('')
}
