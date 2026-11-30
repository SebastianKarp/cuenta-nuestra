import { Fragment, useMemo } from 'react'
import { firstName, formatDayHeading } from '../lib/format'
import { makeColorFor } from '../lib/identity'
import { formatMoney } from '../lib/money'
import { claveDe, mergeMovimientos } from '../lib/movements'
import type { Expense, Settlement } from '../lib/types'
import { useApp } from '../store/AppContext'

interface ExpenseListProps {
  expenses: Expense[]
  /**
   * Los pagos de saldo, para que la lista explique el saldo.
   *
   * Van aparte y no mezclados en `expenses` a proposito: un pago no es un
   * gasto, y si entrara como tal, cualquier funcion que suma gastos lo contaria
   * como consumo. Se mezclan recien al dibujar.
   *
   * Sin esto, alguien suma las filas a mano, le da distinto del saldo, y
   * concluye que la app esta rota. Paso de verdad.
   */
  settlements?: Settlement[]
  onSelect: (expense: Expense) => void
  /** Con encabezados por dia. Sin esto la lista sale plana, para bloques cortos. */
  grouped?: boolean
  emptyMessage?: string
}

export function ExpenseList({ expenses, settlements = [], onSelect, grouped = true, emptyMessage }: ExpenseListProps) {
  const { categoryById, memberName, members, session, group } = useApp()
  const colorFor = useMemo(() => makeColorFor(members.map((m) => m.user_id)), [members])
  const currency = group?.currency ?? 'ARS'
  const live = useMemo(() => mergeMovimientos(expenses, settlements), [expenses, settlements])

  if (live.length === 0) {
    return (
      <div className="empty">
        <span className="emoji">🧾</span>
        {emptyMessage ?? 'Todavía no hay gastos.'}
      </div>
    )
  }

  let lastDay = ''

  return (
    <div>
      {live.map((movimiento) => {
        const showDay = grouped && movimiento.fecha !== lastDay
        if (showDay) lastDay = movimiento.fecha
        const encabezado = showDay ? <div className="day-label">{formatDayHeading(movimiento.fecha)}</div> : null

        /*
         * Un pago no se puede abrir ni editar: no es un gasto, y dejarlo
         * tocable llevaria a una hoja que no sabe que mostrar. Se borra desde
         * el historial de Ajustes, que es donde vive.
         */
        if (movimiento.tipo === 'pago') {
          const { pago } = movimiento
          const loPagueYo = pago.from_user === session?.user.id
          const otro = firstName(memberName(loPagueYo ? pago.to_user : pago.from_user))

          return (
            <Fragment key={claveDe(movimiento)}>
              {encabezado}
              <div className="list-item list-item-quieto">
                <span className="avatar-cat" aria-hidden="true">
                  🤝
                </span>
                <span className="item-body">
                  <span className="item-title">{loPagueYo ? `Le pagaste a ${otro}` : `${otro} te pagó`}</span>
                  <span className="item-sub">
                    <span className="payer-dot" style={{ background: colorFor(pago.from_user) }} aria-hidden="true" />
                    {pago.method ? `${pago.method} · saldo` : 'Saldo'}
                  </span>
                </span>
                <span className="item-amount">
                  <span className="big tnum">{formatMoney(pago.amount_cents, { currency, compact: true })}</span>
                  <span className="small">{loPagueYo ? 'saldaste' : 'te saldó'}</span>
                </span>
              </div>
            </Fragment>
          )
        }

        const expense = movimiento.gasto
        const category = categoryById(expense.category_id)
        const isLoan = expense.kind === 'loan'
        const isPersonal = expense.kind === 'personal'
        const mine = expense.shares.find((s) => s.user_id === session?.user.id)
        const paidByMe = expense.paid_by === session?.user.id

        // Un prestamo se cuenta como lo que es: quien puso la plata y para quien,
        // no "te toca la mitad", que en un prestamo no significa nada.
        // Y en un personal no hay nada que decir sobre quien pago: sos vos, y es
        // lo unico que puede ser. El lugar se usa para lo que si importa, que es
        // que ese gasto no esta en la cuenta de los dos.
        const subtitle = isLoan
          ? paidByMe
            ? `Le prestaste a ${firstName(memberName(expense.shares.find((s) => s.share_cents > 0)?.user_id ?? ''))}`
            : `${firstName(memberName(expense.paid_by))} te prestó`
          : isPersonal
            ? `Personal${category ? ` · ${category.name}` : ''}`
            : `${paidByMe ? 'Pagaste vos' : `Pagó ${firstName(memberName(expense.paid_by))}`}${
                category ? ` · ${category.name}` : ''
              }`

        return (
          <Fragment key={claveDe(movimiento)}>
            {encabezado}

            <button className="list-item" onClick={() => onSelect(expense)}>
              <span className="avatar-cat" aria-hidden="true">
                {isLoan ? '🤝' : (category?.emoji ?? '💸')}
              </span>

              <span className="item-body">
                <span className="item-title">{expense.description}</span>
                <span className="item-sub">
                  {/* El punto dice quién puso la plata. Mismo color en toda la app. */}
                  <span className="payer-dot" style={{ background: colorFor(expense.paid_by) }} aria-hidden="true" />
                  {subtitle}
                  {expense.source === 'recurring' ? ' · 🔁' : ''}
                  {expense.pending ? ' · ⏳ sin sincronizar' : ''}
                </span>
              </span>

              <span className="item-amount">
                <span className="big tnum">
                  {formatMoney(Math.round(expense.amount_cents * expense.fx_rate), { currency, compact: true })}
                </span>
                <span className="small">
                  {isLoan
                    ? 'préstamo'
                    : isPersonal
                      ? // "te toca todo" no agrega nada: ya se sabe que es entero tuyo.
                        ''
                      : mine
                        ? `te toca ${formatMoney(Math.round(mine.share_cents * expense.fx_rate), { currency, compact: true })}`
                        : ''}
                </span>
              </span>
            </button>
          </Fragment>
        )
      })}
    </div>
  )
}
