import { useMemo } from 'react'
import { formatMoney, parseAmountToCents } from '../lib/money'
import { SplitError, splitAmount, type SplitMode, type SplitWeight } from '../lib/split'
import type { UUID } from '../lib/types'

interface Person {
  id: UUID
  name: string
}

interface SplitEditorProps {
  amountCents: number
  currency: string
  people: Person[]
  mode: SplitMode
  weights: SplitWeight[]
  onChange: (mode: SplitMode, weights: SplitWeight[]) => void
}

const MODES: { value: SplitMode; label: string }[] = [
  { value: 'equal', label: 'Mitades' },
  { value: 'percent', label: '%' },
  { value: 'exact', label: 'Montos' },
  { value: 'shares', label: 'Partes' },
]

/**
 * El porcentaje que se tipea aca es solo la intencion. Lo que se guarda son los
 * centavos exactos que le tocan a cada uno, calculados una unica vez, para que el
 * balance no dependa de recalcular la division en cada pantalla.
 *
 * La vista previa muestra siempre la plata resultante, no el porcentaje: nadie
 * discute por un 60/40, se discute por los $28.380.
 */
export function SplitEditor({ amountCents, currency, people, mode, weights, onChange }: SplitEditorProps) {
  const weightOf = (id: UUID) => weights.find((w) => w.userId === id)?.weight ?? 0

  const preview = useMemo(() => {
    try {
      return { lines: splitAmount(amountCents, mode, weights), error: null as string | null }
    } catch (e) {
      return {
        lines: null,
        error: e instanceof SplitError ? e.message : 'No se puede repartir así.',
      }
    }
  }, [amountCents, mode, weights])

  const shareOf = (id: UUID) => preview.lines?.find((l) => l.userId === id)?.shareCents ?? 0

  function setMode(next: SplitMode) {
    if (next === mode) return

    // Al cambiar de modo arrancamos del reparto actual en plata, para que la
    // pantalla no salte a otro numero de golpe.
    const current = preview.lines ?? people.map((p) => ({ userId: p.id, shareCents: 0, weight: 1 }))

    if (next === 'equal') {
      onChange(next, people.map((p) => ({ userId: p.id, weight: 1 })))
    } else if (next === 'percent') {
      onChange(
        next,
        people.map((p) => {
          const cents = current.find((l) => l.userId === p.id)?.shareCents ?? 0
          const pct = amountCents > 0 ? Math.round((cents / amountCents) * 1000) / 10 : 100 / people.length
          return { userId: p.id, weight: pct }
        }),
      )
    } else if (next === 'exact') {
      onChange(
        next,
        people.map((p) => ({ userId: p.id, weight: current.find((l) => l.userId === p.id)?.shareCents ?? 0 })),
      )
    } else {
      onChange(next, people.map((p) => ({ userId: p.id, weight: 1 })))
    }
  }

  function setWeight(id: UUID, raw: string) {
    const parsed =
      mode === 'exact'
        ? (parseAmountToCents(raw, currency) ?? 0)
        : Number(raw.replace(',', '.')) || 0

    let next = people.map((p) => ({
      userId: p.id,
      weight: p.id === id ? Math.max(0, parsed) : weightOf(p.id),
    }))

    // Con dos personas, mover una mueve la otra: es lo que uno espera que pase.
    if (people.length === 2 && (mode === 'percent' || mode === 'exact')) {
      const other = people.find((p) => p.id !== id)!
      const total = mode === 'percent' ? 100 : amountCents
      next = next.map((w) =>
        w.userId === other.id ? { ...w, weight: Math.max(0, Math.round((total - Math.max(0, parsed)) * 100) / 100) } : w,
      )
    }

    onChange(mode, next)
  }

  const assigned = preview.lines?.reduce((acc, l) => acc + l.shareCents, 0) ?? 0
  const cierra = preview.lines !== null && assigned === amountCents

  return (
    <div className="stack">
      <div className="segmented" role="group" aria-label="Cómo se divide">
        {MODES.map((m) => (
          <button key={m.value} type="button" aria-pressed={mode === m.value} onClick={() => setMode(m.value)}>
            {m.label}
          </button>
        ))}
      </div>

      <div>
        {people.map((p) => (
          <div className="split-row" key={p.id}>
            <span>{p.name}</span>

            {mode === 'equal' ? (
              <span className="muted">a medias</span>
            ) : (
              <input
                className="split-input"
                inputMode="decimal"
                aria-label={`${mode === 'percent' ? 'Porcentaje' : mode === 'exact' ? 'Monto' : 'Partes'} de ${p.name}`}
                value={
                  mode === 'exact'
                    ? formatMoney(weightOf(p.id), { currency, withSymbol: false })
                    : String(weightOf(p.id))
                }
                onChange={(e) => setWeight(p.id, e.target.value)}
                onFocus={(e) => e.target.select()}
              />
            )}

            <span className="split-preview">{formatMoney(shareOf(p.id), { currency, compact: true })}</span>
          </div>
        ))}
      </div>

      {preview.error ? (
        <p className="error-text">{preview.error}</p>
      ) : (
        <div className={`split-total ${cierra ? 'ok' : 'bad'}`}>
          <span>{cierra ? 'El reparto cierra' : 'Falta ajustar'}</span>
          <span className="tnum">
            {formatMoney(assigned, { currency, compact: true })} de {formatMoney(amountCents, { currency, compact: true })}
          </span>
        </div>
      )}
    </div>
  )
}
