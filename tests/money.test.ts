import { describe, expect, it } from 'vitest'
import { formatMoney, parseAmountToCents } from '../src/lib/money'

describe('parseAmountToCents', () => {
  const cases: [string, number | null][] = [
    ['1234', 123_400],
    ['1234,56', 123_456],
    ['1234.56', 123_456],
    ['1.234,56', 123_456],
    ['1,234.56', 123_456],
    ['1.500', 150_000],
    ['1.234.567', 123_456_700],
    ['12,5', 1_250],
    ['12.5', 1_250],
    ['0,99', 99],
    ['$ 1.234,56', 123_456],
    ['$1234', 123_400],
    ['0', 0],
    [',50', 50],
    ['10,999', 1_099],
    ['', null],
    ['abc', null],
    ['   ', null],
  ]

  for (const [input, expected] of cases) {
    it(`interpreta ${JSON.stringify(input)} como ${expected}`, () => {
      expect(parseAmountToCents(input)).toBe(expected)
    })
  }

  it('respeta monedas sin decimales', () => {
    expect(parseAmountToCents('1500', 'CLP')).toBe(1500)
    expect(parseAmountToCents('1.500', 'CLP')).toBe(1500)
  })
})

describe('formatMoney', () => {
  it('formatea en pesos argentinos', () => {
    const out = formatMoney(123_456, { currency: 'ARS' })
    expect(out).toContain('1.234,56')
  })

  it('oculta decimales redondos en modo compacto', () => {
    expect(formatMoney(150_000, { currency: 'ARS', compact: true })).not.toContain(',00')
  })

  it('muestra el signo de los negativos una sola vez', () => {
    const out = formatMoney(-5_000, { currency: 'ARS' })
    expect(out.startsWith('-')).toBe(true)
    expect(out.match(/-/g)).toHaveLength(1)
  })
})
