import { useMemo, useState } from 'react'
import { CashCard } from '../components/CashCard'
import { CategorySheet } from '../components/CategorySheet'
import { CategoryBars, MonthlyBars, SplitMeter, type CategorySelection } from '../components/charts'
import { ExpenseSheet } from '../components/ExpenseSheet'
import { paidByMember, spendingByMember } from '../lib/balance'
import { monthCash } from '../lib/cash'
import { firstName, formatMonthTitle } from '../lib/format'
import { makeColorFor } from '../lib/identity'
import { formatMoney } from '../lib/money'
import {
  biggestExpenses,
  byCategory,
  byMonth,
  currentMonthKey,
  dailyAverage,
  filterExpenses,
  monthRange,
  type Scope,
  shiftMonth,
  toMyShare,
  totalLent,
  totalSpent,
} from '../lib/stats'
import type { Expense } from '../lib/types'
import { useApp } from '../store/AppContext'

type Period = 'month' | 'year' | 'all'

/**
 * "Todo lo mío" no es lo mismo que "todo": es MI PARTE de lo compartido más mis
 * gastos personales. Por eso la lista se proyecta antes de agregar (toMyShare):
 * un súper de $40.000 al 50% entra como $20.000, que es lo que efectivamente
 * salió de mi bolsillo. La lista de Gastos hace lo contrario y muestra el monto
 * entero, porque ahí cada fila es un movimiento que pasó, no plata mía.
 */
const ALCANCES: { valor: Scope; etiqueta: string }[] = [
  { valor: 'shared', etiqueta: 'Compartido' },
  { valor: 'personal', etiqueta: 'Personal' },
  { valor: 'mine', etiqueta: 'Todo lo mío' },
]

export function Stats() {
  const { expenses, categories, members, group, memberName, session, settlements, salaries, incomes } = useApp()
  const [period, setPeriod] = useState<Period>('month')
  const [monthKey, setMonthKey] = useState(currentMonthKey())
  const [scope, setScope] = useState<Scope>('shared')
  const [desglose, setDesglose] = useState<CategorySelection | null>(null)
  const [editando, setEditando] = useState<Expense | null>(null)

  const currency = group?.currency ?? 'ARS'
  const meId = session?.user.id ?? ''
  const esCompartido = scope === 'shared'

  const people = useMemo(
    () =>
      // El usuario actual va primero: es su app, se lee mejor con uno de referencia.
      [...members]
        .sort((a, b) => (a.user_id === meId ? -1 : b.user_id === meId ? 1 : 0))
        .map((m) => ({
          id: m.user_id,
          name: firstName(memberName(m.user_id)),
        })),
    [members, memberName, meId],
  )

  // Fuera de lo compartido no hay dos personas que comparar: hay una.
  const gente = esCompartido ? people : people.filter((p) => p.id === meId)

  const colorFor = useMemo(() => makeColorFor(members.map((m) => m.user_id)), [members])

  const range = useMemo(() => {
    if (period === 'month') return monthRange(monthKey)
    if (period === 'year')
      return {
        from: `${monthKey.slice(0, 4)}-01-01`,
        to: `${monthKey.slice(0, 4)}-12-31`,
      }
    return {}
  }, [period, monthKey])

  const proyectar = useMemo(
    () => (lista: typeof expenses) => (esCompartido ? lista : toMyShare(lista, meId)),
    [esCompartido, meId],
  )

  const scoped = useMemo(
    () => proyectar(filterExpenses(expenses, { ...range, scope, meId })),
    [expenses, range, scope, meId, proyectar],
  )

  // La serie de meses no se recorta al período: es lo que le da contexto.
  const historial = useMemo(
    () => proyectar(filterExpenses(expenses, { scope, meId })),
    [expenses, scope, meId, proyectar],
  )

  // Los prestamos se piden aparte solo para poder aclarar que quedaron afuera.
  const lentCents = useMemo(
    () => (esCompartido ? totalLent(filterExpenses(expenses, { ...range, includeLoans: true })) : 0),
    [expenses, range, esCompartido],
  )

  const total = totalSpent(scoped)
  const slices = useMemo(() => byCategory(scoped, categories), [scoped, categories])

  /**
   * El desglose de una categoría.
   *
   * Solo se guarda QUÉ categoría está abierta, no sus gastos ni su total: así,
   * si desde la hoja le ponés categoría a un gasto, la lista y el número se
   * recalculan solos y ese gasto desaparece de "Sin categoría" en el momento.
   *
   * El total sale de `scoped` —que en "Todo lo mío" es tu parte— para coincidir
   * con la barra que se tocó. La lista sale de los gastos REALES, porque cada
   * fila abre el gasto para editarlo y uno proyectado no se puede guardar.
   */
  const gastosDelDesglose = useMemo(() => {
    if (!desglose) return []
    return filterExpenses(expenses, { ...range, scope, meId })
      .filter((e) => desglose.ids.includes(e.category_id))
      .sort((a, b) => b.spent_at.localeCompare(a.spent_at) || b.created_at.localeCompare(a.created_at))
  }, [desglose, expenses, range, scope, meId])

  const totalDelDesglose = desglose ? totalSpent(scoped.filter((e) => desglose.ids.includes(e.category_id))) : 0
  const months = useMemo(
    () =>
      byMonth(
        historial,
        gente.map((p) => p.id),
        6,
        monthKey,
      ),
    [historial, gente, monthKey],
  )
  const spent = useMemo(() => spendingByMember(scoped), [scoped])
  const paid = useMemo(() => paidByMember(scoped), [scoped])
  const biggest = useMemo(() => biggestExpenses(scoped, 5), [scoped])

  const periodLabel =
    period === 'month' ? formatMonthTitle(monthKey) : period === 'year' ? monthKey.slice(0, 4) : 'Desde siempre'

  /**
   * La cuenta de uno solo tiene sentido en "Todo lo mío": es el mismo recorte
   * —tu plata— visto por el otro lado. En "Compartido" sería un dato ajeno al
   * resto de la pantalla, y en "Personal" mezclaría el sueldo entero con una
   * lista que a propósito deja lo compartido afuera.
   *
   * Es del mes calendario, así que en "Año" y "Todo" no se muestra: no existe
   * "lo que te quedó" de doce meses distintos.
   */
  const cash = useMemo(
    () =>
      monthCash({
        userId: meId,
        monthKey,
        expenses,
        settlements,
        salaries,
        incomes,
      }),
    [meId, monthKey, expenses, settlements, salaries, incomes],
  )
  /**
   * En "Personal" la tarjeta aparece reducida a un solo numero: cuanta plata
   * tenes. Mirando en que se te va lo tuyo, la pregunta que sigue es siempre
   * esa, y tenerla arriba evita ir a buscarla a otra pestaña.
   *
   * Ahi solo tiene sentido si la app sabe de algun ingreso: sin eso no hay
   * "disponible" que mostrar, y la pantalla se queda como estaba.
   */
  const hayIngresos = cash.leftCents !== null
  const compacta = scope === 'personal'
  const mostrarCuenta =
    period === 'month' && (scope === 'mine' || (scope === 'personal' && hayIngresos))

  const rotuloGastado = esCompartido ? 'Gastado' : scope === 'personal' ? 'Gastado en lo tuyo' : 'Te salió'
  // En "Todo lo mío" las cifras son la parte de uno, no el precio de la cosa:
  // un súper de $40.000 a medias figura en $20.000. Los títulos lo dicen para
  // que nadie lea $20.000 y crea que el súper salió eso.
  const rotuloCategorias = scope === 'mine' ? 'En qué se te va la plata' : 'En qué se va la plata'
  const rotuloGrandes = scope === 'mine' ? 'Los cinco que más te costaron' : 'Los cinco más grandes'

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Estadísticas</h1>
      </div>

      {/*
        Dos controles iguales, uno arriba del otro, se leen como uno solo mal
        dibujado. El rótulo no es decoración: es lo único que dice que estos tres
        botones responden una pregunta distinta que los tres de abajo.
      */}
      <div className="eyebrow" style={{ marginBottom: -4 }}>
        De quién es la plata
      </div>
      <div className="seg" role="radiogroup" aria-label="De quién es la plata">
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

      <div className="eyebrow" style={{ marginBottom: -4 }}>
        Período
      </div>
      <div className="segmented" role="group" aria-label="Período">
        <button aria-pressed={period === 'month'} onClick={() => setPeriod('month')}>
          Mes
        </button>
        <button aria-pressed={period === 'year'} onClick={() => setPeriod('year')}>
          Año
        </button>
        <button aria-pressed={period === 'all'} onClick={() => setPeriod('all')}>
          Todo
        </button>
      </div>

      {period === 'month' && (
        <div className="row-between">
          <button className="btn btn-ghost btn-sm" onClick={() => setMonthKey(shiftMonth(monthKey, -1))}>
            ‹
          </button>
          <strong>{formatMonthTitle(monthKey)}</strong>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setMonthKey(shiftMonth(monthKey, 1))}
            disabled={monthKey === currentMonthKey()}
          >
            ›
          </button>
        </div>
      )}

      {/* Cifra heroe: el total del periodo, sin grafico, porque es un solo numero. */}
      {!mostrarCuenta && (
        <section className="card">
          <div className="eyebrow">
            {rotuloGastado} · {periodLabel}
          </div>
          <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-0.03em' }} className="tnum">
            {formatMoney(total, { currency, compact: true })}
          </div>
          {period === 'month' && monthKey === currentMonthKey() && (
            <p className="hint" style={{ margin: '4px 0 0' }}>
              {formatMoney(dailyAverage(historial, monthKey, { scope, meId }), {
                currency,
                compact: true,
              })}{' '}
              por día en promedio
            </p>
          )}
          {scope === 'mine' && (
            <p className="hint" style={{ margin: '4px 0 0' }}>
              Tu parte de lo compartido más tus gastos personales.
            </p>
          )}
          {lentCents > 0 && (
            <p className="hint" style={{ margin: '4px 0 0' }}>
              🤝 No incluye {formatMoney(lentCents, { currency, compact: true })} en préstamos: cambiaron de mano, no se
              gastaron.
            </p>
          )}
        </section>
      )}

      {mostrarCuenta && (
        <CashCard
          cash={cash}
          costCents={total}
          costLabel={compacta ? 'Gastado en lo tuyo' : 'Te costó'}
          dailyCents={monthKey === currentMonthKey() ? dailyAverage(historial, monthKey, { scope, meId }) : null}
          compact={compacta}
          currency={currency}
          periodLabel={periodLabel}
        />
      )}

      {/* Comparar dos personas solo tiene sentido cuando la plata es de las dos. */}
      {esCompartido && (
        <section className="card">
          <h2 className="section-title" style={{ margin: '0 0 4px' }}>
            A cuánto le tocó a cada uno
          </h2>
          <p className="hint" style={{ margin: '0 0 12px' }}>
            Su parte del gasto, sin importar quién puso la plata.
          </p>
          <SplitMeter people={people} values={spent} currency={currency} colorFor={colorFor} />

          <div
            style={{
              marginTop: 16,
              paddingTop: 12,
              borderTop: '1px solid var(--linea)',
            }}
          >
            <h2 className="section-title" style={{ margin: '0 0 4px' }}>
              Cuánto adelantó cada uno
            </h2>
            <p className="hint" style={{ margin: '0 0 12px' }}>
              Lo que salió de su bolsillo. Es otra pregunta, y es la que genera la deuda.
            </p>
            <SplitMeter people={people} values={paid} currency={currency} colorFor={colorFor} />
          </div>
        </section>
      )}

      <section className="card">
        <h2 className="section-title" style={{ margin: '0 0 10px' }}>
          Últimos 6 meses
        </h2>
        <MonthlyBars months={months} people={gente} currency={currency} colorFor={colorFor} />
      </section>

      <section className="card">
        <h2 className="section-title" style={{ margin: '0 0 10px' }}>
          {rotuloCategorias}
        </h2>
        <CategoryBars slices={slices} currency={currency} onSelect={setDesglose} />
      </section>

      <section className="card card-flush">
        <h2 className="section-title" style={{ margin: 0, padding: '14px 16px 6px' }}>
          {rotuloGrandes}
        </h2>
        {biggest.length === 0 ? (
          <p className="hint" style={{ padding: '0 16px 16px' }}>
            {scope === 'personal' ? 'Todavía no anotaste gastos personales.' : 'Sin gastos en este período.'}
          </p>
        ) : (
          <table className="data-table" style={{ padding: '0 16px' }}>
            <tbody>
              {biggest.map((e) => (
                <tr key={e.id}>
                  <td style={{ paddingLeft: 16 }}>{e.description}</td>
                  <td style={{ paddingRight: 16 }}>
                    {formatMoney(Math.round(e.amount_cents * e.fx_rate), {
                      currency,
                      compact: true,
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/*
        Una hoja por vez, nunca apiladas: al tocar un gasto, el desglose se
        oculta y el editor ocupa su lugar; al cerrar el editor, el desglose
        vuelve con la lista ya actualizada. Dos hojas abiertas se cerrarían
        juntas con un solo Escape.
      */}
      {editando ? (
        <ExpenseSheet editing={editando} onClose={() => setEditando(null)} />
      ) : (
        desglose && (
          <CategorySheet
            seleccion={desglose}
            gastos={gastosDelDesglose}
            totalCents={totalDelDesglose}
            scope={scope}
            currency={currency}
            periodLabel={periodLabel}
            onSelect={setEditando}
            onClose={() => setDesglose(null)}
          />
        )
      )}
    </div>
  )
}
