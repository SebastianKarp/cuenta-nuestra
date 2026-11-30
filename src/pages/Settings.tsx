import { useState } from 'react'
import { AccountSettings } from '../components/AccountSettings'
import { CategorySettings } from '../components/CategorySettings'
import { NotificationSettings } from '../components/NotificationSettings'
import { RecurringSheet } from '../components/RecurringSheet'
import { firstName, formatLongDate } from '../lib/format'
import { makeColorFor } from '../lib/identity'
import { formatMoney } from '../lib/money'
import { describeRecurrence, installmentProgress } from '../lib/recurring'
import type { RecurringRule } from '../lib/types'
import { useApp } from '../store/AppContext'
import { exportCsv } from '../lib/export'
import { guardarTema, leerTema, type Tema } from '../lib/theme'

const TEMAS: { valor: Tema; etiqueta: string }[] = [
  { valor: 'auto', etiqueta: 'Automático' },
  { valor: 'claro', etiqueta: 'Claro' },
  { valor: 'oscuro', etiqueta: 'Oscuro' },
]

export function Settings() {
  const {
    group,
    members,
    recurring,
    settlements,
    expenses,
    categories,
    memberName,
    session,
    createInvite,
    saveDefaultSplit,
    signOut,
    queued,
  } = useApp()

  const [invite, setInvite] = useState<string | null>(null)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null)
  const [creatingRule, setCreatingRule] = useState(false)
  const [splitDraft, setSplitDraft] = useState<Record<string, number> | null>(null)
  const [savingSplit, setSavingSplit] = useState(false)
  const [tema, setTema] = useState<Tema>(() => leerTema())

  const currency = group?.currency ?? 'ARS'
  const colorFor = makeColorFor(members.map((m) => m.user_id))
  const me = members.find((m) => m.user_id === session?.user.id)
  const other = members.find((m) => m.user_id !== session?.user.id)

  const currentBps: Record<string, number> =
    splitDraft ??
    Object.fromEntries(members.map((m) => [m.user_id, m.default_share_bps ?? Math.round(10000 / members.length)]))

  async function generateInvite() {
    setInviteError(null)
    try {
      setInvite(await createInvite())
    } catch (e) {
      setInviteError(e instanceof Error ? e.message : 'No se pudo generar el código.')
    }
  }

  async function persistSplit(bps: Record<string, number> | null) {
    setSavingSplit(true)
    try {
      await saveDefaultSplit(bps)
      setSplitDraft(null)
    } finally {
      setSavingSplit(false)
    }
  }

  const liveSettlements = settlements.filter((s) => !s.deleted_at)

  return (
    <>
      <div className="screen">
        <div className="screen-head">
          <h1>Ajustes</h1>
        </div>

        {/* ------------------------------------------------------- el grupo */}
        <section className="card">
          <h2 className="section-title" style={{ margin: '0 0 8px' }}>
            {group?.name}
          </h2>
          <div className="stack">
            {members.map((m) => (
              <div className="row-between" key={m.user_id}>
                <span>
                  {m.profile?.display_name ?? 'Alguien'}
                  {m.user_id === session?.user.id && <span className="muted"> · vos</span>}
                </span>
                <span className="badge">{m.role === 'owner' ? 'creador' : 'miembro'}</span>
              </div>
            ))}
          </div>

          {members.length < 2 && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--linea)' }}>
              <p className="hint" style={{ marginTop: 0 }}>
                Falta la otra persona. Generá un código y pasáselo: entra a la app, toca "Unirme" y lo
                escribe.
              </p>
              {invite ? (
                <div className="card" style={{ textAlign: 'center', background: 'var(--hueco)' }}>
                  <div className="money" style={{ fontSize: 32, fontWeight: 700, letterSpacing: '0.22em' }}>{invite}</div>
                  <p className="hint" style={{ margin: '6px 0 0' }}>
                    Vence en 7 días y sirve una sola vez.
                  </p>
                </div>
              ) : (
                <button className="btn btn-primary btn-block" onClick={generateInvite}>
                  Generar código de invitación
                </button>
              )}
              {inviteError && <p className="error-text">{inviteError}</p>}
            </div>
          )}
        </section>

        {/* ------------------------------------------- reparto por defecto */}
        {members.length === 2 && me && other && (
          <section className="card">
            <h2 className="section-title" style={{ margin: '0 0 4px' }}>
              Reparto por defecto
            </h2>
            <p className="hint" style={{ margin: '0 0 12px' }}>
              Si uno gana más y acordaron un porcentaje fijo, cargalo acá y cada gasto nuevo ya viene dividido así. Se
              puede cambiar gasto por gasto.
            </p>

            <label className="label" htmlFor="split-range">
              {firstName(memberName(me.user_id))} {Math.round((currentBps[me.user_id] ?? 5000) / 100)}% ·{' '}
              {firstName(memberName(other.user_id))} {Math.round((currentBps[other.user_id] ?? 5000) / 100)}%
            </label>
            <input
              id="split-range"
              type="range"
              min={0}
              max={100}
              step={5}
              style={{ width: '100%', accentColor: colorFor(me.user_id) }}
              value={Math.round((currentBps[me.user_id] ?? 5000) / 100)}
              onChange={(e) => {
                const mine = Number(e.target.value) * 100
                setSplitDraft({ [me.user_id]: mine, [other.user_id]: 10000 - mine })
              }}
            />

            <div className="row" style={{ marginTop: 10, gap: 8 }}>
              <button
                className="btn btn-primary btn-sm"
                disabled={!splitDraft || savingSplit}
                onClick={() => persistSplit(currentBps)}
              >
                {savingSplit ? 'Guardando...' : 'Guardar'}
              </button>
              <button className="btn btn-quiet btn-sm" onClick={() => persistSplit(null)} disabled={savingSplit}>
                Volver a mitades
              </button>
            </div>
          </section>
        )}

        {/* --------------------------------------------------- categorias */}
        <CategorySettings />

        {/* ----------------------------------------------- sueldo e ingresos */}
        <AccountSettings />

        {/* --------------------------------------------------- recurrentes */}
        <section className="card">
          <div className="row-between" style={{ marginBottom: 8 }}>
            <h2 className="section-title" style={{ margin: 0 }}>
              Gastos recurrentes
            </h2>
            <button className="btn btn-ghost btn-sm" onClick={() => setCreatingRule(true)}>
              + Nuevo
            </button>
          </div>

          {recurring.length === 0 ? (
            <p className="hint" style={{ margin: 0 }}>
              Alquiler, expensas, Netflix. Se cargan solos cuando llega la fecha.
            </p>
          ) : (
            <div className="stack">
              {recurring.map((rule) => {
                const cuotas = installmentProgress(rule)
                return (
                  <button
                    key={rule.id}
                    className="row-between"
                    style={{ width: '100%', textAlign: 'left', padding: '10px 0' }}
                    onClick={() => setEditingRule(rule)}
                  >
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontWeight: 600 }}>
                        {rule.description}
                        {cuotas?.finished && <span className="badge" style={{ marginLeft: 8 }}>terminada</span>}
                      </span>
                      <br />
                      <span className="hint">
                        {cuotas
                          ? cuotas.finished
                            ? `Se pagaron las ${cuotas.total} cuotas`
                            : `Cuota ${cuotas.next} de ${cuotas.total} · el ${formatLongDate(rule.next_run_on)}`
                          : `${describeRecurrence(rule)} · próximo ${formatLongDate(rule.next_run_on)}`}
                        {!rule.is_active && ' · pausado'}
                      </span>
                    </span>
                    <span className="tnum" style={{ fontWeight: 600, textAlign: 'right', flex: '0 0 auto' }}>
                      {formatMoney(rule.amount_cents, { currency, compact: true })}
                      {cuotas && !cuotas.finished && (
                        <>
                          <br />
                          <span className="hint">faltan {cuotas.remaining}</span>
                        </>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </section>

        {/* ------------------------------------------------ historial pagos */}
        <section className="card">
          <h2 className="section-title" style={{ margin: '0 0 8px' }}>
            Historial de saldos
          </h2>
          {liveSettlements.length === 0 ? (
            <p className="hint" style={{ margin: 0 }}>
              Cuando cierren un mes va a quedar registrado acá.
            </p>
          ) : (
            <table className="data-table">
              <tbody>
                {liveSettlements.slice(0, 12).map((s) => (
                  <tr key={s.id}>
                    <td>
                      {firstName(memberName(s.from_user))} → {firstName(memberName(s.to_user))}
                      <br />
                      <span className="hint">
                        {formatLongDate(s.settled_at)}
                        {s.method ? ` · ${s.method}` : ''}
                      </span>
                    </td>
                    <td>{formatMoney(s.amount_cents, { currency, compact: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* ------------------------------------------------------- avisos */}
        <NotificationSettings />

        {/* ---------------------------------------------------- apariencia */}
        <section className="card">
          <h2 className="section-title" style={{ margin: '0 0 4px' }}>
            Apariencia
          </h2>
          <p className="hint" style={{ margin: '0 0 12px' }}>
            Vale solo para este teléfono. Cada uno elige el suyo.
          </p>
          <div className="seg" role="radiogroup" aria-label="Tema de la app">
            {TEMAS.map((opcion) => (
              <button
                key={opcion.valor}
                type="button"
                role="radio"
                aria-checked={tema === opcion.valor}
                className="seg-btn"
                onClick={() => {
                  setTema(opcion.valor)
                  guardarTema(opcion.valor)
                }}
              >
                {opcion.etiqueta}
              </button>
            ))}
          </div>
        </section>

        {/* -------------------------------------------------------- cuenta */}
        <section className="card">
          <div className="stack">
            <button
              className="btn btn-ghost btn-block"
              onClick={() => exportCsv(expenses, categories, memberName, group?.name ?? 'gastos')}
            >
              Exportar todo a CSV
            </button>
            <p className="hint" style={{ margin: 0 }}>
              Tus datos son tuyos: el CSV sale completo y se abre en cualquier planilla.
            </p>
          </div>
        </section>

        <section className="card">
          <div className="row-between">
            <span className="hint">
              {queued > 0 ? `${queued} cambio(s) esperando conexión` : 'Todo sincronizado'}
            </span>
            <button className="btn btn-quiet btn-sm" onClick={() => void signOut()}>
              Cerrar sesión
            </button>
          </div>
        </section>
      </div>

      {(creatingRule || editingRule) && (
        <RecurringSheet
          editing={editingRule}
          onClose={() => {
            setCreatingRule(false)
            setEditingRule(null)
          }}
        />
      )}
    </>
  )
}
