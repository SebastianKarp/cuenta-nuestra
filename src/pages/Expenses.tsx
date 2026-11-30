import { useMemo, useState } from 'react'
import { ExpenseList } from '../components/ExpenseList'
import { ExpenseSheet } from '../components/ExpenseSheet'
import { formatMonthTitle } from '../lib/format'
import { formatMoney } from '../lib/money'
import {
  currentMonthKey,
  filterExpenses,
  isLoan,
  monthRange,
  type Scope,
  shiftMonth,
  totalLent,
  totalSpent,
} from '../lib/stats'
import type { Expense } from '../lib/types'
import { useApp } from '../store/AppContext'

/**
 * Acá el alcance es un filtro y nada más: cada fila sigue mostrando lo que costó
 * la cosa, no lo que le tocó a uno. Por eso el tercer botón dice "Todos" y no
 * "Todo lo mío" como en Estadísticas: son dos preguntas distintas y no conviene
 * que compartan nombre.
 */
const ALCANCES: { valor: Scope; etiqueta: string }[] = [
  { valor: 'shared', etiqueta: 'Compartidos' },
  { valor: 'personal', etiqueta: 'Personales' },
  { valor: 'mine', etiqueta: 'Todos' },
]

export function Expenses() {
  const { expenses, categories, group, session, settlements } = useApp()
  const [monthKey, setMonthKey] = useState(currentMonthKey())
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Expense | null>(null)
  const [scope, setScope] = useState<Scope>('shared')

  const currency = group?.currency ?? 'ARS'
  const meId = session?.user.id ?? ''
  const range = monthRange(monthKey)
  const isCurrentMonth = monthKey === currentMonthKey()

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    // La lista si muestra los prestamos: son movimientos que pasaron y hay que
    // poder encontrarlos. Lo que no hacen es sumar al total gastado de arriba.
    return filterExpenses(expenses, { ...range, includeLoans: true, scope, meId }).filter((e) => {
      if (categoryId && e.category_id !== categoryId) return false
      if (q && !e.description.toLowerCase().includes(q)) return false
      return true
    })
  }, [expenses, range.from, range.to, categoryId, query, scope, meId])

  /**
   * Los pagos del mes que se esta mirando. No suman al total gastado de arriba
   * —no son consumo— pero sin ellos la lista del mes no explica el saldo.
   *
   * En "Personales" no aparecen: ahi no hay cuenta de a dos que saldar.
   */
  const pagosDelMes = useMemo(
    () =>
      scope === 'personal'
        ? []
        : settlements.filter((s) => !s.deleted_at && s.settled_at >= range.from && s.settled_at <= range.to),
    [settlements, range.from, range.to, scope],
  )

  const lentCents = totalLent(visible)
  const spendingCount = visible.filter((e) => !isLoan(e)).length

  const vacio =
    query || categoryId
      ? 'Nada coincide con ese filtro.'
      : scope === 'personal'
        ? 'No anotaste gastos personales este mes.'
        : 'No hay gastos este mes.'

  return (
    <>
      <div className="screen">
        <div className="screen-head">
          <h1>Gastos</h1>
        </div>

        <div className="seg" role="radiogroup" aria-label="Qué gastos mostrar">
          {ALCANCES.map((a) => (
            <button
              key={a.valor}
              type="button"
              role="radio"
              aria-checked={scope === a.valor}
              className="seg-btn"
              onClick={() => setScope(a.valor)}
            >
              {a.etiqueta}
            </button>
          ))}
        </div>

        <div className="card">
          <div className="row-between">
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setMonthKey(shiftMonth(monthKey, -1))}
              aria-label="Mes anterior"
            >
              ‹
            </button>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontWeight: 650 }}>{formatMonthTitle(monthKey)}</div>
              <div className="hint tnum">
                {formatMoney(totalSpent(visible), { currency, compact: true })} · {spendingCount}{' '}
                {spendingCount === 1 ? 'gasto' : 'gastos'}
              </div>
              {lentCents > 0 && (
                <div className="hint tnum">
                  + {formatMoney(lentCents, { currency, compact: true })} en préstamos
                </div>
              )}
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setMonthKey(shiftMonth(monthKey, 1))}
              disabled={isCurrentMonth}
              aria-label="Mes siguiente"
            >
              ›
            </button>
          </div>
        </div>

        <input
          className="input"
          type="search"
          placeholder="Buscar un gasto"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className="chips">
          <button className="chip" aria-pressed={categoryId === null} onClick={() => setCategoryId(null)}>
            Todas
          </button>
          {categories
            .filter((c) => !c.is_archived)
            .map((c) => (
              <button
                key={c.id}
                className="chip"
                aria-pressed={categoryId === c.id}
                onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}
              >
                <span aria-hidden="true">{c.emoji}</span>
                {c.name}
              </button>
            ))}
        </div>

        <div className="ledger" style={{ paddingTop: 4 }}>
          <ExpenseList expenses={visible} settlements={pagosDelMes} onSelect={setEditing} emptyMessage={vacio} />
        </div>
      </div>

      {editing && <ExpenseSheet editing={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
