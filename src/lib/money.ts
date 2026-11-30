/**
 * Todo el dinero de la app vive como enteros en centavos.
 * Nunca, bajo ninguna circunstancia, se usa punto flotante para representar plata:
 * 0.1 + 0.2 !== 0.3 y a los doscientos gastos el balance queda descuadrado sin
 * que nadie pueda explicar por que.
 */

export type Cents = number

export const CENTS_PER_UNIT = 100

/** Monedas soportadas con su cantidad de decimales (algunas no tienen). */
const CURRENCY_DECIMALS: Record<string, number> = {
  ARS: 2,
  USD: 2,
  EUR: 2,
  BRL: 2,
  UYU: 2,
  CLP: 0,
  PYG: 0,
  JPY: 0,
}

export function currencyDecimals(currency: string): number {
  return CURRENCY_DECIMALS[currency.toUpperCase()] ?? 2
}

/**
 * Convierte lo que la persona tipeo a centavos.
 *
 * Acepta la forma en que realmente se escribe un monto en el celular:
 *   "1.234,56"  "1234,56"  "1234.56"  "$ 1.234"  "1234"  "12,5"
 *
 * Regla de desambiguacion cuando hay un solo separador:
 *   - una coma es siempre decimal ("12,5" -> 12.50)
 *   - un punto seguido de exactamente 3 digitos es separador de miles ("1.500" -> 1500),
 *     que es como se escribe en es-AR. En cualquier otro caso el punto es decimal
 *     ("12.5" -> 12.50, "1.50" -> 1.50).
 * Cuando hay ambos separadores, el ultimo en aparecer es el decimal.
 *
 * Devuelve null si el texto no representa un monto valido.
 */
export function parseAmountToCents(input: string, currency = 'ARS'): Cents | null {
  if (typeof input !== 'string') return null

  // Limpiamos simbolos, espacios normales y espacios finos/no-rompibles del teclado.
  const cleaned = input
    .replace(/[\s   ]/g, '')
    .replace(/[^0-9.,-]/g, '')
    .trim()

  if (cleaned === '' || cleaned === '-') return null

  const negative = cleaned.startsWith('-')
  const body = negative ? cleaned.slice(1) : cleaned
  if (!/^[0-9.,]+$/.test(body)) return null

  const lastComma = body.lastIndexOf(',')
  const lastDot = body.lastIndexOf('.')

  let decimalSepIndex = -1
  if (lastComma >= 0 && lastDot >= 0) {
    decimalSepIndex = Math.max(lastComma, lastDot)
  } else if (lastComma >= 0) {
    decimalSepIndex = lastComma
  } else if (lastDot >= 0) {
    const digitsAfter = body.length - lastDot - 1
    const before = body.slice(0, lastDot)
    // "1.500" y "1.234.567" son miles. "12.5", "0.500" y ".50" son decimales.
    const isThousandsGrouping = digitsAfter === 3 && before !== '' && before !== '0'
    decimalSepIndex = isThousandsGrouping ? -1 : lastDot
  }

  let intPart: string
  let fracPart: string
  if (decimalSepIndex === -1) {
    intPart = body.replace(/[.,]/g, '')
    fracPart = ''
  } else {
    intPart = body.slice(0, decimalSepIndex).replace(/[.,]/g, '')
    fracPart = body.slice(decimalSepIndex + 1).replace(/[.,]/g, '')
  }

  if (intPart === '' && fracPart === '') return null
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracPart)) return null

  const decimals = currencyDecimals(currency)
  // Truncamos, no redondeamos: si alguien tipea 10,999 el monto es 10,99.
  // Redondear para arriba inventaria un centavo que nadie gasto.
  const frac = (fracPart + '0'.repeat(decimals)).slice(0, decimals)
  const digits = (intPart || '0') + frac
  const value = Number(digits)
  if (!Number.isFinite(value) || !Number.isSafeInteger(value)) return null

  return negative ? -value : value
}

/** Centavos -> unidades, solo para mostrar. Nunca para calcular. */
export function centsToUnits(cents: Cents, currency = 'ARS'): number {
  return cents / 10 ** currencyDecimals(currency)
}

export function unitsToCents(units: number, currency = 'ARS'): Cents {
  return Math.round(units * 10 ** currencyDecimals(currency))
}

const formatterCache = new Map<string, Intl.NumberFormat>()

function getFormatter(currency: string, opts: { withSymbol: boolean; locale: string }): Intl.NumberFormat {
  const key = `${currency}|${opts.withSymbol}|${opts.locale}`
  const cached = formatterCache.get(key)
  if (cached) return cached
  const decimals = currencyDecimals(currency)
  const fmt = new Intl.NumberFormat(opts.locale, {
    style: opts.withSymbol ? 'currency' : 'decimal',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
  formatterCache.set(key, fmt)
  return fmt
}

export interface FormatOptions {
  currency?: string
  locale?: string
  withSymbol?: boolean
  /** Oculta los decimales cuando el monto es redondo. Util en listas densas. */
  compact?: boolean
  /** Antepone + o - explicitamente. Para balances. */
  signed?: boolean
}

export function formatMoney(cents: Cents, options: FormatOptions = {}): string {
  const { currency = 'ARS', locale = 'es-AR', withSymbol = true, compact = false, signed = false } = options

  const decimals = currencyDecimals(currency)
  const abs = Math.abs(cents)
  const hideDecimals = compact && decimals > 0 && abs % 10 ** decimals === 0

  let text: string
  if (hideDecimals) {
    text = new Intl.NumberFormat(locale, {
      style: withSymbol ? 'currency' : 'decimal',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(centsToUnits(abs, currency))
  } else {
    text = getFormatter(currency, { withSymbol, locale }).format(centsToUnits(abs, currency))
  }

  if (signed && cents > 0) return `+${text}`
  if (cents < 0) return `-${text}`
  return text
}

/** El simbolo suelto, para prefijar un input. */
export function currencySymbol(currency: string, locale = 'es-AR'): string {
  const parts = new Intl.NumberFormat(locale, { style: 'currency', currency }).formatToParts(0)
  return parts.find((p) => p.type === 'currency')?.value ?? '$'
}
