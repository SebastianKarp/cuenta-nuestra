import { describe, expect, it } from 'vitest'
import { SplitError, defaultWeightsFor, splitAmount } from '../src/lib/split'

const A = 'aaaa1111-0000-0000-0000-000000000001'
const B = 'bbbb2222-0000-0000-0000-000000000002'
const C = 'cccc3333-0000-0000-0000-000000000003'

const sum = (lines: { shareCents: number }[]) => lines.reduce((acc, l) => acc + l.shareCents, 0)

describe('splitAmount', () => {
  it('divide en partes iguales', () => {
    const lines = splitAmount(10_000, 'equal', [{ userId: A, weight: 1 }, { userId: B, weight: 1 }])
    expect(lines.map((l) => l.shareCents).sort()).toEqual([5000, 5000])
  })

  it('reparte el centavo suelto en vez de perderlo', () => {
    // $0,05 entre dos: 3 y 2, nunca 2 y 2.
    const lines = splitAmount(5, 'equal', [{ userId: A, weight: 1 }, { userId: B, weight: 1 }])
    expect(sum(lines)).toBe(5)
    expect(lines.map((l) => l.shareCents).sort((x, y) => x - y)).toEqual([2, 3])
  })

  it('$10 entre tres suma exactamente $10', () => {
    const lines = splitAmount(1000, 'equal', [
      { userId: A, weight: 1 },
      { userId: B, weight: 1 },
      { userId: C, weight: 1 },
    ])
    expect(sum(lines)).toBe(1000)
    expect(lines.map((l) => l.shareCents).sort((x, y) => x - y)).toEqual([333, 333, 334])
  })

  it('aplica porcentajes que no son 50/50', () => {
    const lines = splitAmount(100_000, 'percent', [
      { userId: A, weight: 65 },
      { userId: B, weight: 35 },
    ])
    expect(lines.find((l) => l.userId === A)!.shareCents).toBe(65_000)
    expect(lines.find((l) => l.userId === B)!.shareCents).toBe(35_000)
  })

  it('soporta porcentajes con decimales sin perder centavos', () => {
    const lines = splitAmount(999_99, 'percent', [
      { userId: A, weight: 33.33 },
      { userId: B, weight: 33.33 },
      { userId: C, weight: 33.34 },
    ])
    expect(sum(lines)).toBe(999_99)
  })

  it('reparte por partes (2 a 1)', () => {
    const lines = splitAmount(90_00, 'shares', [
      { userId: A, weight: 2 },
      { userId: B, weight: 1 },
    ])
    expect(lines.find((l) => l.userId === A)!.shareCents).toBe(60_00)
    expect(lines.find((l) => l.userId === B)!.shareCents).toBe(30_00)
  })

  it('acepta que uno se haga cargo del 100%', () => {
    const lines = splitAmount(4_500, 'percent', [
      { userId: A, weight: 100 },
      { userId: B, weight: 0 },
    ])
    expect(lines.find((l) => l.userId === A)!.shareCents).toBe(4_500)
    expect(lines.find((l) => l.userId === B)!.shareCents).toBe(0)
  })

  it('valida montos exactos que no cierran', () => {
    expect(() =>
      splitAmount(10_000, 'exact', [{ userId: A, weight: 6_000 }, { userId: B, weight: 3_000 }]),
    ).toThrow(SplitError)
  })

  it('acepta montos exactos que cierran', () => {
    const lines = splitAmount(10_000, 'exact', [
      { userId: A, weight: 6_000 },
      { userId: B, weight: 4_000 },
    ])
    expect(sum(lines)).toBe(10_000)
  })

  it('es determinista: el orden de los participantes no cambia el resultado', () => {
    const forward = splitAmount(1000, 'equal', [
      { userId: A, weight: 1 },
      { userId: B, weight: 1 },
      { userId: C, weight: 1 },
    ])
    const backward = splitAmount(1000, 'equal', [
      { userId: C, weight: 1 },
      { userId: B, weight: 1 },
      { userId: A, weight: 1 },
    ])
    const key = (ls: { userId: string; shareCents: number }[]) =>
      Object.fromEntries(ls.map((l) => [l.userId, l.shareCents]))
    expect(key(forward)).toEqual(key(backward))
  })

  it('la suma cierra para cualquier monto (propiedad, 2000 casos)', () => {
    for (let amount = 0; amount < 2000; amount++) {
      const lines = splitAmount(amount, 'percent', [
        { userId: A, weight: 61.5 },
        { userId: B, weight: 38.5 },
      ])
      expect(sum(lines)).toBe(amount)
    }
  })

  it('rechaza repartos que suman cero', () => {
    expect(() =>
      splitAmount(1000, 'percent', [{ userId: A, weight: 0 }, { userId: B, weight: 0 }]),
    ).toThrow(SplitError)
  })

  it('rechaza participantes repetidos', () => {
    expect(() =>
      splitAmount(1000, 'equal', [{ userId: A, weight: 1 }, { userId: A, weight: 1 }]),
    ).toThrow(SplitError)
  })
})

describe('defaultWeightsFor', () => {
  it('usa el reparto acordado del grupo cuando esta completo', () => {
    const r = defaultWeightsFor([
      { userId: A, defaultShareBps: 6500 },
      { userId: B, defaultShareBps: 3500 },
    ])
    expect(r.mode).toBe('percent')
    expect(r.weights).toEqual([{ userId: A, weight: 65 }, { userId: B, weight: 35 }])
  })

  it('cae en partes iguales si el acuerdo no suma 100%', () => {
    const r = defaultWeightsFor([
      { userId: A, defaultShareBps: 6500 },
      { userId: B, defaultShareBps: null },
    ])
    expect(r.mode).toBe('equal')
  })
})
