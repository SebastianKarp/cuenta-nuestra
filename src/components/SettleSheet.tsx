import { useState } from 'react'
import { firstName } from '../lib/format'
import { currencySymbol, formatMoney, parseAmountToCents } from '../lib/money'
import { todayISO } from '../lib/recurring'
import { useApp } from '../store/AppContext'
import { Sheet } from './Sheet'

const METHODS = ['Transferencia', 'Efectivo', 'Mercado Pago', 'Otro']

/**
 * "Ya se pago" no borra ni resetea nada: agrega un movimiento de saldo.
 * Asi queda el historial de cada cierre de mes y el balance se puede
 * reconstruir entero desde el primer gasto.
 */
export function SettleSheet({ onClose }: { onClose: () => void }) {
  const { group, balance, memberName, settleUp, session } = useApp()
  const debt = balance.debts[0]

  const currency = group?.currency ?? 'ARS'
  const [amountText, setAmountText] = useState(
    debt ? formatMoney(debt.amountCents, { currency, withSymbol: false, compact: true }) : '',
  )
  const [settledAt, setSettledAt] = useState(todayISO())
  const [method, setMethod] = useState(METHODS[0]!)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const amountCents = parseAmountToCents(amountText, currency) ?? 0

  if (!debt) {
    return (
      <Sheet title="Saldar" onClose={onClose}>
        <div className="empty">
          <span className="emoji">🤝</span>
          Ya están a mano. No hay nada que saldar.
        </div>
      </Sheet>
    )
  }

  const payer = firstName(memberName(debt.from))
  const receiver = firstName(memberName(debt.to))
  const soyYoElQuePaga = debt.from === session?.user.id

  async function confirm() {
    setFormError(null)
    if (amountCents <= 0) return setFormError('Poné un monto.')
    if (amountCents > debt!.amountCents) {
      setFormError(`No se puede saldar más de ${formatMoney(debt!.amountCents, { currency, compact: true })}.`)
      return
    }
    setSaving(true)
    try {
      await settleUp({
        fromUser: debt!.from,
        toUser: debt!.to,
        amountCents,
        settledAt,
        method,
        note: note.trim() || null,
      })
      onClose()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo registrar el pago.')
      setSaving(false)
    }
  }

  const parcial = amountCents > 0 && amountCents < debt.amountCents

  return (
    <Sheet title="Registrar pago" onClose={onClose}>
      <div className="stack" style={{ gap: 16 }}>
        <p className="secondary" style={{ margin: 0 }}>
          {soyYoElQuePaga ? `Le pagás a ${receiver}` : `${payer} te paga`} para cerrar la cuenta.
        </p>

        <div className="amount-input">
          <span className="cur">{currencySymbol(currency)}</span>
          <input
            data-autofocus
            inputMode="decimal"
            aria-label="Monto del pago"
            size={Math.max(1, amountText.length)}
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
        </div>

        {parcial && (
          <p className="hint" style={{ textAlign: 'center' }}>
            Pago parcial: van a quedar{' '}
            <strong>{formatMoney(debt.amountCents - amountCents, { currency, compact: true })}</strong> pendientes.
          </p>
        )}

        <div className="field">
          <span className="label">Cómo</span>
          <div className="chips">
            {METHODS.map((m) => (
              <button key={m} type="button" className="chip" aria-pressed={method === m} onClick={() => setMethod(m)}>
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="settled-at">
            Cuándo
          </label>
          <input
            id="settled-at"
            className="input"
            type="date"
            value={settledAt}
            max={todayISO()}
            onChange={(e) => setSettledAt(e.target.value)}
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="settle-note">
            Nota (opcional)
          </label>
          <input
            id="settle-note"
            className="input"
            placeholder="Ej: cierre de agosto"
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        {formError && <p className="error-text">{formError}</p>}

        <button className="btn btn-primary btn-block" onClick={confirm} disabled={saving || amountCents <= 0}>
          {saving ? 'Registrando...' : 'Marcar como pagado'}
        </button>
      </div>
    </Sheet>
  )
}
