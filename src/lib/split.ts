import type { Cents } from './money'

/**
 * Como se reparte un gasto.
 *
 *  equal   -> mitades exactas (o en N partes iguales si algun dia son mas de dos)
 *  percent -> "60% vos, 40% yo". weight = porcentaje, admite decimales (33,33)
 *  shares  -> "vos dos partes, yo una". weight = cantidad de partes
 *  exact   -> "de los $4.700, $3.200 son mios". weight = centavos, deben sumar el total
 */
export type SplitMode = 'equal' | 'percent' | 'shares' | 'exact'

export interface SplitWeight {
  userId: string
  /** Ver SplitMode: el significado depende del modo. */
  weight: number
}

export interface SplitLine {
  userId: string
  shareCents: Cents
  /** El input original, para poder reabrir el gasto y editarlo sin perder la intencion. */
  weight: number
}

export class SplitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SplitError'
  }
}

const MAX_WEIGHT_DECIMALS = 6

function decimalsOf(n: number): number {
  if (Number.isInteger(n)) return 0
  const text = String(n)
  if (text.includes('e') || text.includes('E')) return MAX_WEIGHT_DECIMALS
  const dot = text.indexOf('.')
  return dot === -1 ? 0 : Math.min(text.length - dot - 1, MAX_WEIGHT_DECIMALS)
}

/**
 * Reparte `amountCents` entre los participantes segun sus pesos.
 *
 * El punto delicado es el resto. $10 entre 3 da 3,33 + 3,33 + 3,33 = 9,99: falta un
 * centavo. Se usa el metodo del resto mayor (largest remainder): cada uno se lleva la
 * parte entera y los centavos sobrantes van, de a uno, a quienes quedaron con la
 * fraccion mas grande. Con empate, decide el peso mayor y despues el userId, de forma
 * que dos dispositivos distintos calculen exactamente lo mismo.
 *
 * Toda la cuenta es aritmetica entera con BigInt: el resultado no depende del orden ni
 * del redondeo de punto flotante, y la suma de las partes es SIEMPRE igual al total.
 */
export function splitAmount(amountCents: Cents, mode: SplitMode, weights: SplitWeight[]): SplitLine[] {
  if (!Number.isSafeInteger(amountCents)) {
    throw new SplitError('El monto debe ser un entero de centavos.')
  }
  if (amountCents < 0) {
    throw new SplitError('El monto no puede ser negativo.')
  }
  if (weights.length === 0) {
    throw new SplitError('Un gasto necesita al menos un participante.')
  }
  const ids = new Set(weights.map((w) => w.userId))
  if (ids.size !== weights.length) {
    throw new SplitError('Hay un participante repetido en el reparto.')
  }

  if (mode === 'exact') {
    return splitExact(amountCents, weights)
  }

  const effective: SplitWeight[] =
    mode === 'equal' ? weights.map((w) => ({ userId: w.userId, weight: 1 })) : weights

  for (const w of effective) {
    if (!Number.isFinite(w.weight) || w.weight < 0) {
      throw new SplitError('Los pesos del reparto tienen que ser números positivos.')
    }
  }

  // Escalamos los pesos a enteros para no arrastrar floats (33,33% -> 3333).
  const scale = 10 ** Math.max(...effective.map((w) => decimalsOf(w.weight)))
  const intWeights = effective.map((w) => BigInt(Math.round(w.weight * scale)))
  const totalWeight = intWeights.reduce((a, b) => a + b, 0n)

  if (totalWeight === 0n) {
    throw new SplitError('El reparto suma cero: alguien tiene que hacerse cargo del gasto.')
  }

  const amount = BigInt(amountCents)
  const base: bigint[] = []
  const remainders: bigint[] = []
  let assigned = 0n

  for (const w of intWeights) {
    const numerator = amount * w
    const q = numerator / totalWeight
    base.push(q)
    remainders.push(numerator % totalWeight)
    assigned += q
  }

  let leftover = amount - assigned

  // Orden determinista: resto mayor, luego peso mayor, luego userId alfabetico.
  const order = effective
    .map((w, i) => ({ i, userId: w.userId, remainder: remainders[i]!, weight: intWeights[i]! }))
    .sort((a, b) => {
      if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1
      if (a.weight !== b.weight) return a.weight > b.weight ? -1 : 1
      return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0
    })

  const extra = new Array<bigint>(effective.length).fill(0n)
  let k = 0
  while (leftover > 0n && k < order.length) {
    extra[order[k]!.i] = 1n
    leftover -= 1n
    k += 1
  }

  return effective.map((w, i) => ({
    userId: w.userId,
    shareCents: Number(base[i]! + extra[i]!),
    weight: mode === 'equal' ? 1 : w.weight,
  }))
}

function splitExact(amountCents: Cents, weights: SplitWeight[]): SplitLine[] {
  let sum = 0
  for (const w of weights) {
    if (!Number.isSafeInteger(w.weight) || w.weight < 0) {
      throw new SplitError('En montos exactos, cada parte tiene que ser un entero de centavos.')
    }
    sum += w.weight
  }
  if (sum !== amountCents) {
    throw new SplitError(`Las partes suman ${sum} centavos y el gasto es de ${amountCents}.`)
  }
  return weights.map((w) => ({ userId: w.userId, shareCents: w.weight, weight: w.weight }))
}

/** Chequeo barato para usar en la UI antes de mandar el gasto. */
export function sharesAreConsistent(amountCents: Cents, lines: Pick<SplitLine, 'shareCents'>[]): boolean {
  return lines.reduce((acc, l) => acc + l.shareCents, 0) === amountCents
}

/**
 * Reparto por defecto de un grupo: cada miembro trae su porcentaje configurado
 * (util cuando uno gana mas y acordaron 65/35 fijo). Si no hay nada configurado,
 * cae en partes iguales.
 */
export function defaultWeightsFor(
  members: { userId: string; defaultShareBps?: number | null }[],
): { mode: SplitMode; weights: SplitWeight[] } {
  const configured = members.filter((m) => typeof m.defaultShareBps === 'number' && m.defaultShareBps! > 0)
  const total = configured.reduce((acc, m) => acc + (m.defaultShareBps ?? 0), 0)

  if (configured.length === members.length && total === 10_000) {
    return {
      mode: 'percent',
      weights: members.map((m) => ({ userId: m.userId, weight: (m.defaultShareBps ?? 0) / 100 })),
    }
  }
  return { mode: 'equal', weights: members.map((m) => ({ userId: m.userId, weight: 1 })) }
}
