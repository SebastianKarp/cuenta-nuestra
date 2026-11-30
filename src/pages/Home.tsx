import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BalanceBeam } from '../components/BalanceBeam'
import { ExpenseList } from '../components/ExpenseList'
import { ExpenseSheet } from '../components/ExpenseSheet'
import { SettleSheet } from '../components/SettleSheet'
import { firstName, formatMonthTitle, formatPercent } from '../lib/format'
import { makeColorFor } from '../lib/identity'
import { formatMoney } from '../lib/money'
import {
  compareToPreviousMonth,
  currentMonthKey,
  daysSinceLastEntryBy,
  filterExpenses,
  monthRange,
  totalSpent,
} from '../lib/stats'
import type { Expense } from '../lib/types'
import { useApp } from '../store/AppContext'

/**
 * La pantalla de inicio responde UNA pregunta y le da todo el peso visual de la
 * app: cuánto se debe y para qué lado. El resto es contexto y se mantiene en
 * silencio, sin cajas, separado apenas por reglas como en un libro de cuentas.
 */
export function Home() {
  const { balance, group, members, memberName, expenses, settlements, session } = useApp()
  const [editing, setEditing] = useState<Expense | null>(null)
  const [settling, setSettling] = useState(false)
  const [adding, setAdding] = useState(false)

  const currency = group?.currency ?? 'ARS'
  const monthKey = currentMonthKey()
  const range = monthRange(monthKey)
  const meId = session?.user.id ?? ''

  const colorFor = useMemo(() => makeColorFor(members.map((m) => m.user_id)), [members])
  const monthExpenses = useMemo(() => filterExpenses(expenses, range), [expenses, range.from, range.to])
  const monthTotal = totalSpent(monthExpenses)
  const comparison = useMemo(() => compareToPreviousMonth(expenses, monthKey), [expenses, monthKey])

  const owedToMe = balance.myNetCents > 0
  const otherId = balance.counterpartId
  const other = otherId ? firstName(memberName(otherId)) : null
  const lastSettlement = settlements.filter((s) => !s.deleted_at)[0]

  /**
   * Inicio es la cuenta de a dos y nada mas: los prestamos si (son movimientos
   * que pasaron entre los dos), los personales no. Poner un gasto personal
   * debajo de un total que no lo cuenta invita a sumar mal.
   *
   * El filtro va ANTES del slice: cortar primero y filtrar despues dejaria la
   * lista mas corta cada vez que hay algo borrado arriba.
   */
  const ultimos = useMemo(() => filterExpenses(expenses, { includeLoans: true }).slice(0, 7), [expenses])

  /**
   * Los pagos de saldo entran en la lista, y son los que la hacen cerrar: son
   * el movimiento que pone el contador en cero. Mientras solo se veian en
   * Ajustes, sumar las filas a mano daba distinto del saldo y parecia un error.
   *
   * Se recortan a la fecha del gasto mas viejo que se muestra, para no traer
   * un pago de hace tres meses debajo de la lista de esta semana.
   */
  const ultimosPagos = useMemo(() => {
    const desde = ultimos[ultimos.length - 1]?.spent_at
    return settlements.filter((s) => !s.deleted_at && (!desde || s.settled_at >= desde))
  }, [settlements, ultimos])

  const diasSinAnotar = useMemo(() => daysSinceLastEntryBy(expenses, meId), [expenses, meId])
  const mostrarRecordatorio = diasSinAnotar !== null && diasSinAnotar >= 3

  return (
    <>
      <div className="screen">
        <div className="topbar">
          <span className="eyebrow">{group?.name ?? 'Cuenta'}</span>
          <span className="eyebrow">{formatMonthTitle(monthKey)}</span>
        </div>

        <section className="balance">
          <div className="balance-lede">
            {balance.isSettled ? 'Están a mano' : owedToMe ? `${other} te debe` : `Le debés a ${other}`}
          </div>

          <div className={`balance-figure${balance.isSettled ? ' settled' : ''}`}>
            {formatMoney(Math.abs(balance.myNetCents), { currency, compact: true })}
          </div>

          {otherId && (
            <BalanceBeam
              meName={firstName(memberName(meId))}
              meColor={colorFor(meId)}
              otherName={other ?? ''}
              otherColor={colorFor(otherId)}
              netCents={balance.myNetCents}
              referenceCents={monthTotal}
            />
          )}

          {balance.isSettled ? (
            <p className="hint" style={{ margin: '10px 0 0' }}>
              {lastSettlement
                ? `Último cierre: ${formatMoney(lastSettlement.amount_cents, { currency, compact: true })}`
                : 'Anotá un gasto para empezar.'}
            </p>
          ) : (
            <div className="balance-actions">
              <button className="btn btn-primary" onClick={() => setSettling(true)}>
                Ya se pagó
              </button>
            </div>
          )}
        </section>

        {mostrarRecordatorio && (
          <div className="row-between" style={{ padding: '0 2px' }}>
            <span>
              <span style={{ fontWeight: 650 }}>Hace {diasSinAnotar} días que no anotás nada</span>
              <br />
              <span className="hint">¿Quedó algo sin cargar? Se puede poner con fecha de ayer.</span>
            </span>
            <button className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
              Anotar
            </button>
          </div>
        )}

        <section className="ledger">
          <div className="ledger-head" style={{ paddingTop: 14 }}>
            <span className="section-title">Gastado este mes</span>
          </div>
          <div
            className="money"
            style={{ fontSize: 30, fontWeight: 700, letterSpacing: '-0.04em', padding: '0 2px 2px' }}
          >
            {formatMoney(monthTotal, { currency, compact: true })}
          </div>
          {/*
            La comparación va DEBAJO del número y no al lado del título: decir
            "vs lo mismo del mes pasado" —que es lo que de verdad compara— no
            entra en media línea y partía el encabezado en dos.
          */}
          {comparison.changeRatio !== null && (
            <p className="hint" style={{ margin: '0 2px 4px' }}>
              {comparison.changeRatio > 0 ? '↑' : '↓'} {formatPercent(Math.abs(comparison.changeRatio))}{' '}
              {comparison.partial ? 'vs lo mismo del mes pasado' : 'vs el mes pasado'}
            </p>
          )}
        </section>

        <section className="ledger">
          <div className="ledger-head" style={{ paddingTop: 14 }}>
            <span className="section-title">Últimos movimientos</span>
            <Link to="/gastos" className="hint" style={{ textDecoration: 'underline' }}>
              Ver todos
            </Link>
          </div>
          <ExpenseList
            expenses={ultimos}
            settlements={ultimosPagos}
            onSelect={setEditing}
            emptyMessage="Tocá el + y anotá el primero."
          />
        </section>
      </div>

      {adding && <ExpenseSheet onClose={() => setAdding(false)} />}
      {editing && <ExpenseSheet editing={editing} onClose={() => setEditing(null)} />}
      {settling && <SettleSheet onClose={() => setSettling(false)} />}
    </>
  )
}
