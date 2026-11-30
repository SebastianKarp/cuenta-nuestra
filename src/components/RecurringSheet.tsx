import { useMemo, useState } from 'react'
import { firstName, formatLongDate } from '../lib/format'
import { currencySymbol, formatMoney, parseAmountToCents } from '../lib/money'
import { firstOccurrence, lastInstallmentDate, todayISO } from '../lib/recurring'
import { defaultWeightsFor, type SplitMode, type SplitWeight } from '../lib/split'
import type { RecurringFrequency, RecurringRule } from '../lib/types'
import { useApp } from '../store/AppContext'
import { Sheet } from './Sheet'
import { SplitEditor } from './SplitEditor'

interface RecurringSheetProps {
  onClose: () => void
  editing?: RecurringRule | null
}

/**
 * El alquiler, las expensas y Netflix son el 80% de lo que una pareja que convive
 * carga todos los meses. Definirlos una vez y que aparezcan solos es la diferencia
 * entre usar la app y abandonarla en marzo.
 */
export function RecurringSheet({ onClose, editing }: RecurringSheetProps) {
  const { group, members, categories, session, saveRecurring, deleteRecurring, memberName } = useApp()

  const currency = group?.currency ?? 'ARS'
  const people = useMemo(
    () => members.map((m) => ({ id: m.user_id, name: firstName(memberName(m.user_id)) })),
    [members, memberName],
  )

  const initial = useMemo(() => {
    if (editing) {
      return {
        mode: editing.split_mode,
        weights: people.map((p) => ({ userId: p.id, weight: editing.split_config?.[p.id] ?? 1 })),
      }
    }
    const d = defaultWeightsFor(members.map((m) => ({ userId: m.user_id, defaultShareBps: m.default_share_bps })))
    return { mode: d.mode, weights: d.weights }
  }, [editing, people, members])

  const [description, setDescription] = useState(editing?.description ?? '')
  const [amountText, setAmountText] = useState(
    editing ? formatMoney(editing.amount_cents, { currency, withSymbol: false, compact: true }) : '',
  )
  const [categoryId, setCategoryId] = useState<string | null>(editing?.category_id ?? null)
  const [paidBy, setPaidBy] = useState(editing?.paid_by ?? session?.user.id ?? people[0]?.id ?? '')
  const [frequency, setFrequency] = useState<RecurringFrequency>(editing?.frequency ?? 'monthly')
  const [installments, setInstallments] = useState<number | null>(editing?.installments ?? null)
  const [dayOfMonth, setDayOfMonth] = useState<number>(editing?.day_of_month ?? 1)
  const [startsOn, setStartsOn] = useState(editing?.starts_on ?? todayISO())
  const [isActive, setIsActive] = useState(editing?.is_active ?? true)
  const [mode, setMode] = useState<SplitMode>(initial.mode)
  const [weights, setWeights] = useState<SplitWeight[]>(initial.weights)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const amountCents = parseAmountToCents(amountText, currency) ?? 0
  const esCuotas = installments !== null

  const spec = {
    frequency,
    interval_count: 1,
    day_of_month: frequency === 'monthly' ? dayOfMonth : null,
    day_of_week: null,
  }
  const ultimaCuota =
    esCuotas && installments >= 2 ? lastInstallmentDate(startsOn, spec, installments) : null

  async function save() {
    setFormError(null)
    if (!description.trim()) return setFormError('Ponele un nombre.')
    if (amountCents <= 0) return setFormError('Falta el monto.')

    const spec = {
      frequency,
      interval_count: 1,
      day_of_month: frequency === 'monthly' ? dayOfMonth : null,
      day_of_week: null,
    }
    if (esCuotas && (!installments || installments < 2)) {
      return setFormError('¿En cuántas cuotas?')
    }

    setSaving(true)
    try {
      await saveRecurring({
        ...(editing ? { id: editing.id } : {}),
        description: description.trim(),
        amount_cents: amountCents,
        currency,
        category_id: categoryId,
        paid_by: paidBy,
        split_mode: mode,
        split_config: Object.fromEntries(weights.map((w) => [w.userId, w.weight])),
        ...spec,
        installments: esCuotas ? installments : null,
        starts_on: startsOn,
        // Al editar no se retrocede next_run_on: si ya se genero la cuota de este
        // mes, cambiar el monto no tiene que volver a generarla.
        next_run_on: editing ? editing.next_run_on : firstOccurrence(startsOn, spec),
        is_active: isActive,
      })
      onClose()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo guardar.')
      setSaving(false)
    }
  }

  async function remove() {
    if (!editing) return
    if (!confirm(`¿Eliminar "${editing.description}"? Los gastos ya generados quedan.`)) return
    await deleteRecurring(editing.id)
    onClose()
  }

  return (
    <Sheet title={editing ? 'Editar recurrente' : esCuotas ? 'Compra en cuotas' : 'Gasto recurrente'} onClose={onClose}>
      <div className="stack" style={{ gap: 16 }}>
        <div className="field">
          <input
            data-autofocus
            className="input"
            placeholder={esCuotas ? 'Ej: Heladera' : 'Ej: Alquiler'}
            aria-label="Nombre"
            value={description}
            maxLength={120}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="amount-input">
          <span className="cur">{currencySymbol(currency)}</span>
          <input
            inputMode="decimal"
            placeholder="0"
            aria-label="Monto"
            size={Math.max(1, amountText.length)}
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
        </div>

        {/*
          Comprar en cuotas es la forma normal de comprar acá, y es distinta de un
          gasto fijo: tiene principio y fin. Separarlo en dos modos evita que
          alguien tenga que calcular a mano en qué fecha termina la doceava.
        */}
        <div className="field">
          <span className="label">Tipo</span>
          <div className="segmented" role="group" aria-label="Tipo de recurrente">
            <button
              type="button"
              aria-pressed={!esCuotas}
              onClick={() => setInstallments(null)}
              disabled={Boolean(editing)}
            >
              Fijo
            </button>
            <button
              type="button"
              aria-pressed={esCuotas}
              onClick={() => setInstallments(installments ?? 6)}
              disabled={Boolean(editing)}
            >
              🧾 En cuotas
            </button>
          </div>
          {editing && (
            <span className="hint">
              Esto no se cambia después de creado: cambiaría la numeración de las cuotas ya anotadas.
            </span>
          )}
        </div>

        {esCuotas && (
          <div className="field">
            <span className="label">¿Cuántas cuotas?</span>
            <div className="chips">
              {[3, 6, 9, 12, 18, 24].map((n) => (
                <button
                  key={n}
                  type="button"
                  className="chip"
                  aria-pressed={installments === n}
                  onClick={() => setInstallments(n)}
                  disabled={Boolean(editing)}
                >
                  {n}
                </button>
              ))}
            </div>
            <input
              className="input"
              inputMode="numeric"
              aria-label="Cantidad de cuotas"
              style={{ marginTop: 8 }}
              value={installments ?? ''}
              disabled={Boolean(editing)}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/\D/g, ''))
                setInstallments(n > 0 ? Math.min(n, 120) : null)
              }}
            />
          </div>
        )}

        <div className="field">
          <span className="label">{esCuotas ? 'Cada cuánto vence' : 'Cada cuánto'}</span>
          <div className="segmented" role="group" aria-label="Frecuencia">
            {(
              [
                ['monthly', 'Mensual'],
                ['weekly', 'Semanal'],
                ['yearly', 'Anual'],
              ] as const
            ).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={frequency === value} onClick={() => setFrequency(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {frequency === 'monthly' && (
          <div className="field">
            <label className="label" htmlFor="dom">
              Qué día del mes
            </label>
            <select
              id="dom"
              className="select"
              value={dayOfMonth}
              onChange={(e) => setDayOfMonth(Number(e.target.value))}
            >
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  El {d}
                </option>
              ))}
              <option value={-1}>El último día</option>
            </select>
            <span className="hint">
              Los días 29, 30 y 31 no están porque no existen todos los meses. Para el cierre, usá "el último día".
            </span>
          </div>
        )}

        <div className="field">
          <span className="label">Categoría</span>
          <div className="chips">
            {categories
              .filter((c) => !c.is_archived)
              .map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="chip"
                  aria-pressed={categoryId === c.id}
                  onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}
                >
                  <span aria-hidden="true">{c.emoji}</span>
                  {c.name}
                </button>
              ))}
          </div>
        </div>

        <div className="field">
          <span className="label">Lo paga</span>
          <div className="segmented" role="group" aria-label="Quién paga">
            {people.map((p) => (
              <button key={p.id} type="button" aria-pressed={paidBy === p.id} onClick={() => setPaidBy(p.id)}>
                {p.id === session?.user.id ? 'Yo' : p.name}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="label">Se divide</span>
          <SplitEditor
            amountCents={amountCents}
            currency={currency}
            people={people}
            mode={mode}
            weights={weights}
            onChange={(m, w) => {
              setMode(m)
              setWeights(w)
            }}
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="starts-on">
            Desde
          </label>
          <input
            id="starts-on"
            className="input"
            type="date"
            value={startsOn}
            onChange={(e) => setStartsOn(e.target.value)}
            disabled={Boolean(editing)}
          />
        </div>

        {editing && (
          <label className="row" style={{ gap: 10 }}>
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Activo</span>
          </label>
        )}

        {esCuotas && amountCents > 0 && installments >= 2 && ultimaCuota && (
          <div className="card" style={{ background: 'var(--hueco)', padding: '13px 15px', borderRadius: 'var(--r2)' }}>
            <div style={{ fontWeight: 600 }}>
              {installments} cuotas de {formatMoney(amountCents, { currency, compact: true })}
            </div>
            <p className="hint" style={{ margin: '4px 0 0' }}>
              Total {formatMoney(amountCents * installments, { currency, compact: true })} · la última cae el{' '}
              {formatLongDate(ultimaCuota)}. Después se corta sola.
            </p>
          </div>
        )}

        {formError && <p className="error-text">{formError}</p>}

        <button className="btn btn-primary btn-block" onClick={save} disabled={saving}>
          {saving ? 'Guardando...' : editing ? 'Guardar' : esCuotas ? 'Crear compra en cuotas' : 'Crear recurrente'}
        </button>

        {editing && (
          <button className="btn btn-danger btn-block" onClick={remove}>
            Eliminar
          </button>
        )}
      </div>
    </Sheet>
  )
}
