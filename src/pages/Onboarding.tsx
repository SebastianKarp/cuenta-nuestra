import { useState } from 'react'
import { useApp } from '../store/AppContext'

const CURRENCIES = ['ARS', 'USD', 'EUR', 'UYU', 'BRL', 'CLP']

export function Onboarding() {
  const { createGroup, joinGroup, signOut } = useApp()
  const [tab, setTab] = useState<'create' | 'join'>('create')
  const [name, setName] = useState('')
  const [currency, setCurrency] = useState('ARS')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>) {
    setError(null)
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo.')
      setBusy(false)
    }
  }

  return (
    <div className="center-screen">
      <div className="auth-card">
        <div className="brand">
          <span aria-hidden="true">🧾</span> Cuenta Nuestra
        </div>

        <div className="segmented" role="group" aria-label="Crear o unirse">
          <button aria-pressed={tab === 'create'} onClick={() => setTab('create')}>
            Crear cuenta compartida
          </button>
          <button aria-pressed={tab === 'join'} onClick={() => setTab('join')}>
            Unirme
          </button>
        </div>

        {tab === 'create' ? (
          <>
            <div className="field">
              <label className="label" htmlFor="group-name">
                ¿Cómo le ponemos?
              </label>
              <input
                id="group-name"
                className="input"
                placeholder="Ej: Casa"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="label" htmlFor="currency">
                Moneda
              </label>
              <select id="currency" className="select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <button
              className="btn btn-primary btn-block"
              disabled={busy || name.trim().length === 0}
              onClick={() => run(() => createGroup(name.trim(), currency))}
            >
              {busy ? 'Creando...' : 'Crear'}
            </button>
            <p className="hint">Después generás un código para invitar a la otra persona.</p>
          </>
        ) : (
          <>
            <div className="field">
              <label className="label" htmlFor="code">
                Código de invitación
              </label>
              <input
                id="code"
                className="input"
                placeholder="ABC123"
                style={{ textTransform: 'uppercase', letterSpacing: '0.14em', fontSize: 22, textAlign: 'center' }}
                value={code}
                maxLength={6}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            </div>
            <button
              className="btn btn-primary btn-block"
              disabled={busy || code.trim().length < 4}
              onClick={() => run(() => joinGroup(code.trim()))}
            >
              {busy ? 'Entrando...' : 'Unirme'}
            </button>
          </>
        )}

        {error && <p className="error-text">{error}</p>}

        <button className="btn btn-quiet btn-block" onClick={() => void signOut()}>
          Cerrar sesión
        </button>
      </div>
    </div>
  )
}
