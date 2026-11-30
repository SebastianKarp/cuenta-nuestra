import { useState } from 'react'
import { friendlyError, supabase } from '../lib/supabase'

export function Auth() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setMessage(null)
    setBusy(true)

    try {
      if (mode === 'up') {
        const { data, error: e } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: displayName.trim() || email.split('@')[0] } },
        })
        if (e) throw e
        // Con confirmacion de email activada no hay sesion todavia.
        if (!data.session) setMessage('Te mandamos un mail para confirmar la cuenta.')
      } else {
        const { error: e } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (e) throw e
      }
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="center-screen">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand">
          <span aria-hidden="true">🧾</span> Cuenta Nuestra
        </div>
        <p className="secondary" style={{ margin: 0 }}>
          Gastos compartidos para dos, sin discusiones a fin de mes.
        </p>

        {mode === 'up' && (
          <div className="field">
            <label className="label" htmlFor="name">
              Tu nombre
            </label>
            <input
              id="name"
              className="input"
              autoComplete="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
          </div>
        )}

        <div className="field">
          <label className="label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            className="input"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="password">
            Contraseña
          </label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        {error && <p className="error-text">{error}</p>}
        {message && <p className="hint">{message}</p>}

        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Un segundo...' : mode === 'in' ? 'Entrar' : 'Crear cuenta'}
        </button>

        <button
          type="button"
          className="btn btn-quiet btn-block"
          onClick={() => {
            setMode(mode === 'in' ? 'up' : 'in')
            setError(null)
            setMessage(null)
          }}
        >
          {mode === 'in' ? 'No tengo cuenta' : 'Ya tengo cuenta'}
        </button>
      </form>
    </div>
  )
}
