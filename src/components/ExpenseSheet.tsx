import { useMemo, useState } from 'react'
import { firstName, formatDayHeading, shiftDays } from '../lib/format'
import { currencySymbol, formatMoney, parseAmountToCents } from '../lib/money'
import { todayISO } from '../lib/recurring'
import { defaultWeightsFor, type SplitMode, type SplitWeight } from '../lib/split'
import { findPossibleDuplicates } from '../lib/stats'
import type { Expense, ExpenseKind, UUID } from '../lib/types'
import { useApp } from '../store/AppContext'
import { CategoryEditor } from './CategoryEditor'
import { Sheet } from './Sheet'
import { SplitEditor } from './SplitEditor'

interface ExpenseSheetProps {
  onClose: () => void
  /** Si viene, la hoja edita ese movimiento en vez de crear uno nuevo. */
  editing?: Expense | null
}

export function ExpenseSheet({ onClose, editing }: ExpenseSheetProps) {
  const {
    group,
    members,
    categories,
    buckets,
    expenses,
    session,
    memberName,
    addExpense,
    updateExpense,
    deleteExpense,
    addCategory,
  } = useApp()

  const people = useMemo(
    () => members.map((m) => ({ id: m.user_id, name: firstName(m.profile?.display_name) })),
    [members],
  )

  const currency = group?.currency ?? 'ARS'

  const initialSplit = useMemo(() => {
    if (editing) {
      return {
        mode: editing.split_mode,
        weights: people.map((p) => {
          const share = editing.shares.find((s) => s.user_id === p.id)
          return {
            userId: p.id,
            weight: editing.split_mode === 'exact' ? (share?.share_cents ?? 0) : (share?.weight ?? 0),
          }
        }),
      }
    }
    const d = defaultWeightsFor(members.map((m) => ({ userId: m.user_id, defaultShareBps: m.default_share_bps })))
    return { mode: d.mode, weights: d.weights }
  }, [editing, people, members])

  const [kind, setKind] = useState<ExpenseKind>(editing?.kind ?? 'expense')
  const [amountText, setAmountText] = useState(
    editing ? formatMoney(editing.amount_cents, { currency, withSymbol: false, compact: true }) : '',
  )
  const [description, setDescription] = useState(editing?.description ?? '')
  const [categoryId, setCategoryId] = useState<string | null>(editing?.category_id ?? null)
  const [creandoCategoria, setCreandoCategoria] = useState(false)
  const [bucketId, setBucketId] = useState<string | null>(editing?.bucket_id ?? null)
  const [paidBy, setPaidBy] = useState(editing?.paid_by ?? session?.user.id ?? people[0]?.id ?? '')
  const [spentAt, setSpentAt] = useState(editing?.spent_at ?? todayISO())
  const [notes, setNotes] = useState(editing?.notes ?? '')
  const [showNotes, setShowNotes] = useState(Boolean(editing?.notes))
  const [mode, setMode] = useState<SplitMode>(initialSplit.mode)
  const [weights, setWeights] = useState<SplitWeight[]>(initialSplit.weights)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  /** Gastos parecidos encontrados al intentar guardar. null = todavia no se busco. */
  const [duplicates, setDuplicates] = useState<Expense[] | null>(null)

  // Quien recibe la plata prestada. En un prestamo cargado, es el que tiene el 100%.
  const [loanTo, setLoanTo] = useState<UUID>(() => {
    if (editing?.kind === 'loan') {
      const receiver = editing.shares.find((s) => s.share_cents > 0)
      if (receiver) return receiver.user_id
    }
    return people.find((p) => p.id !== (editing?.paid_by ?? session?.user.id))?.id ?? people[0]?.id ?? ''
  })

  const isLoan = kind === 'loan'
  const isPersonal = kind === 'personal'
  const meId = session?.user.id ?? ''
  const amountCents = parseAmountToCents(amountText, currency) ?? 0

  // Con dos personas, el que recibe es siempre el que no puso la plata: no hay
  // nada que preguntar y una pregunta de mas es una oportunidad de equivocarse.
  const receiver = people.length === 2 ? (people.find((p) => p.id !== paidBy)?.id ?? loanTo) : loanTo

  /**
   * Un prestamo es, en el fondo, un gasto que es 100% del que lo recibe: el que
   * pone la plata queda a favor por el total. Se resuelve al guardar y no se
   * toca el editor de division, para que cambiar de "Gasto" a "Prestamo" y
   * volver no pise el reparto que la persona habia armado a mano.
   */
  const effective = isLoan
    ? {
        mode: 'percent' as SplitMode,
        weights: people.map((p) => ({ userId: p.id, weight: p.id === receiver ? 100 : 0 })),
      }
    : isPersonal
      ? // Un solo participante, no dos con uno en cero: un gasto personal no
        // tiene por que dejarle al otro ni una fila vacia en una tabla que no
        // puede leer. La base lo exige (assert_personal_is_solo).
        { mode: 'percent' as SplitMode, weights: [{ userId: meId, weight: 100 }] }
      : { mode, weights }

  const categoryName = categories.find((c) => c.id === categoryId)?.name ?? ''
  /**
   * Con una categoria elegida, el nombre deja de ser obligatorio: "Supermercado"
   * describe el gasto igual de bien que escribirlo a mano, y cada campo que se
   * puede saltear es un gasto menos que queda sin anotar.
   */
  const finalDescription = description.trim() || categoryName
  const canSave = amountCents > 0 && finalDescription.length > 0 && !saving

  const today = todayISO()
  const datePresets = [
    { label: 'Hoy', value: today },
    { label: 'Ayer', value: shiftDays(today, -1) },
    { label: 'Anteayer', value: shiftDays(today, -2) },
  ]
  const [showDatePicker, setShowDatePicker] = useState(
    Boolean(editing) && !datePresets.some((d) => d.value === (editing?.spent_at ?? '')),
  )

  const otroNombre = firstName(people.find((p) => p.id !== meId)?.name)
  const payerName = firstName(people.find((p) => p.id === paidBy)?.name)
  const receiverName = firstName(people.find((p) => p.id === receiver)?.name)
  const loanSentence =
    paidBy === session?.user.id
      ? `Le prestás ${formatMoney(amountCents, { currency, compact: true })} a ${receiverName}`
      : receiver === session?.user.id
        ? `${payerName} te presta ${formatMoney(amountCents, { currency, compact: true })}`
        : `${payerName} le presta ${formatMoney(amountCents, { currency, compact: true })} a ${receiverName}`

  function switchKind(next: ExpenseKind) {
    if (next === kind) return
    const anterior = kind
    setKind(next)
    setFormError(null)

    if (next === 'loan') {
      // Un prestamo no tiene categoria ni seccion: no es consumo de nada.
      setCategoryId(null)
      setBucketId(null)
      if (!description.trim()) setDescription('Préstamo')
    } else if (description.trim() === 'Préstamo') {
      setDescription('')
    }

    if (next === 'personal') {
      // Lo pone quien lo anota, y no pertenece a ninguna seccion compartida.
      setPaidBy(meId)
      setBucketId(null)
    } else if (anterior === 'personal') {
      // Volver de "personal" con el reparto en 100/0 seria heredar algo que
      // nadie eligio. Se vuelve al reparto acordado.
      const d = defaultWeightsFor(members.map((m) => ({ userId: m.user_id, defaultShareBps: m.default_share_bps })))
      setMode(d.mode)
      setWeights(d.weights)
    }
  }

  /**
   * `force` salta el chequeo de duplicados: lo manda el boton "Es otro gasto".
   * El aviso no bloquea nada, solo pregunta una vez.
   */
  async function save(force = false) {
    setFormError(null)
    if (amountCents <= 0) return setFormError('Falta el monto.')
    if (!finalDescription) {
      return setFormError(isLoan ? 'Ponele un nombre al préstamo.' : 'Elegí una categoría o ponele un nombre.')
    }
    if (isLoan && receiver === paidBy) return setFormError('Un préstamo va de una persona a la otra.')
    if (isPersonal && !meId) return setFormError('No sabemos quién sos. Volvé a entrar.')

    if (!force) {
      const parecidos = findPossibleDuplicates(expenses, {
        amountCents,
        spentAt,
        kind,
        excludeId: editing?.id,
      })
      if (parecidos.length > 0) {
        setDuplicates(parecidos)
        return
      }
    }

    setSaving(true)
    try {
      const input = {
        description: finalDescription,
        amountCents,
        currency,
        // Redundante con lo que ya fuerza `switchKind`, y a proposito: es la
        // condicion que la base rechaza, y llegar hasta el servidor para que la
        // rechace seria un error raro de entender desde el celular.
        paidBy: isPersonal ? meId : paidBy,
        spentAt,
        categoryId: isLoan ? null : categoryId,
        bucketId: isLoan || isPersonal ? null : bucketId,
        splitMode: effective.mode,
        weights: effective.weights,
        notes: notes.trim() || null,
        kind,
      }
      if (editing) await updateExpense(editing.id, input)
      else await addExpense(input)
      onClose()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo guardar.')
      setSaving(false)
    }
  }

  async function remove() {
    if (!editing) return
    if (!confirm(`¿Borrar "${editing.description}"? Queda el registro de quién lo borró.`)) return
    await deleteExpense(editing.id)
    onClose()
  }

  const sustantivo = isLoan ? 'préstamo' : isPersonal ? 'gasto personal' : 'gasto'
  const title = `${editing ? 'Editar' : 'Nuevo'} ${sustantivo}`

  return (
    <Sheet title={title} onClose={onClose}>
      <div className="stack" style={{ gap: 16 }}>
        <div className="segmented" role="group" aria-label="Tipo de movimiento">
          <button type="button" aria-pressed={kind === 'expense'} onClick={() => switchKind('expense')}>
            Compartido
          </button>
          <button type="button" aria-pressed={isPersonal} onClick={() => switchKind('personal')}>
            Personal
          </button>
          <button type="button" aria-pressed={isLoan} onClick={() => switchKind('loan')}>
            Préstamo
          </button>
        </div>

        <div className="amount-input">
          <span className="cur">{currencySymbol(currency)}</span>
          <input
            data-autofocus
            inputMode="decimal"
            placeholder="0"
            aria-label="Monto"
            size={Math.max(1, amountText.length)}
            value={amountText}
            onChange={(e) => {
              setAmountText(e.target.value)
              setDuplicates(null)
            }}
            onFocus={(e) => e.target.select()}
          />
        </div>

        <div className="field">
          <input
            className="input"
            placeholder={
              isLoan
                ? '¿Para qué? Ej: para el auto'
                : categoryName || (isPersonal ? '¿En qué fue? Ej: café' : '¿En qué fue? Ej: súper del jueves')
            }
            aria-label="Descripción"
            value={description}
            maxLength={120}
            onChange={(e) => setDescription(e.target.value)}
          />
          {!isLoan && categoryName && !description.trim() && (
            <span className="hint">Se va a guardar como "{categoryName}".</span>
          )}
        </div>

        {!isLoan && (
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

              {/*
                Acá es donde uno se da cuenta de que falta una categoría: con el
                gasto a medio anotar. Mandar a Ajustes a crearla es perder el
                gasto o terminar eligiendo "Otros", que es lo que venía pasando.
              */}
              {!creandoCategoria && (
                <button type="button" className="chip" onClick={() => setCreandoCategoria(true)}>
                  + Nueva
                </button>
              )}
            </div>

            {creandoCategoria && (
              <div style={{ marginTop: 10 }}>
                <CategoryEditor
                  textoGuardar="Crear y elegir"
                  onGuardar={async ({ name, emoji }) => {
                    const nueva = await addCategory(name, emoji)
                    setCategoryId(nueva.id)
                    setCreandoCategoria(false)
                  }}
                  onUsarExistente={(existente) => {
                    setCategoryId(existente.id)
                    setCreandoCategoria(false)
                  }}
                  onCancelar={() => setCreandoCategoria(false)}
                />
              </div>
            )}
          </div>
        )}

        {!isPersonal && (
          <div className="field">
            <span className="label">{isLoan ? 'La plata la pone' : 'Lo pagó'}</span>
            <div className="segmented" role="group" aria-label={isLoan ? 'Quién presta' : 'Quién pagó'}>
              {people.map((p) => (
                <button key={p.id} type="button" aria-pressed={paidBy === p.id} onClick={() => setPaidBy(p.id)}>
                  {p.id === session?.user.id ? 'Yo' : p.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {isLoan && people.length > 2 && (
          <div className="field">
            <span className="label">La recibe</span>
            <div className="segmented" role="group" aria-label="Quién recibe el préstamo">
              {people
                .filter((p) => p.id !== paidBy)
                .map((p) => (
                  <button key={p.id} type="button" aria-pressed={receiver === p.id} onClick={() => setLoanTo(p.id)}>
                    {p.id === session?.user.id ? 'Yo' : p.name}
                  </button>
                ))}
            </div>
          </div>
        )}

        {isLoan ? (
          <div className="card" style={{ background: 'var(--hueco)', padding: '13px 15px', borderRadius: 'var(--r2)' }}>
            <div style={{ fontWeight: 600 }}>{loanSentence}</div>
            <p className="hint" style={{ margin: '4px 0 0' }}>
              Se suma al balance entero, y no cuenta como gasto en las estadísticas.
            </p>
          </div>
        ) : isPersonal ? (
          <div className="card" style={{ background: 'var(--hueco)', padding: '13px 15px', borderRadius: 'var(--r2)' }}>
            <div style={{ fontWeight: 600 }}>Es tuyo y no se comparte</div>
            <p className="hint" style={{ margin: '4px 0 0' }}>
              {otroNombre ? `${otroNombre} no lo ve` : 'La otra persona no lo ve'}: no le llega al teléfono. No toca
              el balance ni la cuenta del mes.
            </p>
          </div>
        ) : (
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
        )}

        {/* Anotar dos dias tarde tiene que costar un toque, no abrir un calendario. */}
        <div className="field">
          <span className="label">Cuando fue</span>
          <div className="chips">
            {datePresets.map((d) => (
              <button
                key={d.value}
                type="button"
                className="chip"
                aria-pressed={spentAt === d.value && !showDatePicker}
                onClick={() => {
                  setSpentAt(d.value)
                  setShowDatePicker(false)
                  setDuplicates(null)
                }}
              >
                {d.label}
              </button>
            ))}
            <button
              type="button"
              className="chip"
              aria-pressed={showDatePicker}
              onClick={() => setShowDatePicker(true)}
            >
              Otra fecha
            </button>
          </div>
          {showDatePicker && (
            <input
              id="spent-at"
              className="input"
              type="date"
              aria-label="Fecha del gasto"
              style={{ marginTop: 8 }}
              value={spentAt}
              max={today}
              onChange={(e) => {
                setSpentAt(e.target.value)
                setDuplicates(null)
              }}
            />
          )}
        </div>

        <div className="row" style={{ gap: 12, alignItems: 'flex-end' }}>
          {!isLoan && !isPersonal && buckets.filter((b) => !b.closed_at).length > 0 && (
            <div className="field" style={{ flex: 1 }}>
              <label className="label" htmlFor="bucket">
                Sección
              </label>
              <select
                id="bucket"
                className="select"
                value={bucketId ?? ''}
                onChange={(e) => setBucketId(e.target.value || null)}
              >
                <option value="">Día a día</option>
                {buckets
                  .filter((b) => !b.closed_at)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.emoji} {b.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
        </div>

        {showNotes ? (
          <div className="field">
            <label className="label" htmlFor="notes">
              Nota
            </label>
            <textarea
              id="notes"
              className="textarea"
              value={notes}
              maxLength={500}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        ) : (
          <button className="btn btn-quiet btn-sm" onClick={() => setShowNotes(true)}>
            + Agregar una nota
          </button>
        )}

        {formError && <p className="error-text">{formError}</p>}

        {duplicates && duplicates.length > 0 ? (
          <div className="card" style={{ borderColor: 'var(--tinta)', borderWidth: 2 }}>
            <div style={{ fontWeight: 650 }}>
              {duplicates.length === 1 ? 'Puede que ya esté anotado' : 'Puede que ya estén anotados'}
            </div>
            <p className="hint" style={{ margin: '4px 0 10px' }}>
              Encontramos {duplicates.length === 1 ? 'un movimiento' : 'movimientos'} del mismo monto por estos días.
            </p>

            <div className="stack" style={{ gap: 8 }}>
              {duplicates.map((d) => (
                <div key={d.id} className="row-between" style={{ gap: 8 }}>
                  <span>
                    <span style={{ fontWeight: 600 }}>{d.description}</span>
                    <br />
                    <span className="hint">
                      {formatDayHeading(d.spent_at)} · pagó {firstName(memberName(d.paid_by))}
                      {d.created_by !== d.paid_by && ` · lo anotó ${firstName(memberName(d.created_by))}`}
                    </span>
                  </span>
                  <span className="tnum" style={{ fontWeight: 600 }}>
                    {formatMoney(Math.round(d.amount_cents * d.fx_rate), { currency, compact: true })}
                  </span>
                </div>
              ))}
            </div>

            <div className="stack" style={{ marginTop: 14, gap: 8 }}>
              <button className="btn btn-primary btn-block" onClick={() => void save(true)} disabled={saving}>
                {saving ? 'Guardando...' : 'Es otro, guardalo igual'}
              </button>
              <button className="btn btn-ghost btn-block" onClick={onClose}>
                Ya estaba, no lo anoto
              </button>
            </div>
          </div>
        ) : (
          <button className="btn btn-primary btn-block" onClick={() => void save()} disabled={!canSave}>
            {saving ? 'Guardando...' : editing ? 'Guardar cambios' : `Anotar ${sustantivo}`}
          </button>
        )}

        {editing && (
          <button className="btn btn-danger btn-block" onClick={remove}>
            {`Borrar ${sustantivo}`}
          </button>
        )}
      </div>
    </Sheet>
  )
}
