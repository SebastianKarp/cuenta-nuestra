import { useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import { ExpenseSheet } from './components/ExpenseSheet'
import { TabBar } from './components/TabBar'
import { Auth } from './pages/Auth'
import { Expenses } from './pages/Expenses'
import { Home } from './pages/Home'
import { Onboarding } from './pages/Onboarding'
import { Settings } from './pages/Settings'
import { Stats } from './pages/Stats'
import { useApp } from './store/AppContext'

function Booting() {
  return (
    <div className="center-screen">
      <div className="spinner" aria-label="Cargando" />
    </div>
  )
}

/** Pantalla honesta para cuando falta conectar Supabase, en vez de una pagina en blanco. */
function Unconfigured() {
  return (
    <div className="center-screen">
      <div className="auth-card">
        <div className="brand">
          <span aria-hidden="true">🧾</span> Cuenta Nuestra
        </div>
        <div className="card">
          <p style={{ marginTop: 0 }}>Falta conectar la base de datos.</p>
          <p className="hint" style={{ margin: 0 }}>
            Copiá <code>.env.example</code> a <code>.env.local</code>, pegá las dos claves de tu proyecto de Supabase y
            reiniciá el servidor. Está paso a paso en el README.
          </p>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const { status, error, dismissError, online, queued } = useApp()
  const [adding, setAdding] = useState(false)

  if (status === 'unconfigured') return <Unconfigured />
  if (status === 'booting') return <Booting />
  if (status === 'signed-out') return <Auth />
  if (status === 'no-group') return <Onboarding />

  return (
    <div className="app">
      {!online && (
        <div className="offline-bar" role="status">
          Sin conexión · {queued > 0 ? `${queued} sin enviar, se mandan solos` : 'lo que anotes se guarda igual'}
        </div>
      )}

      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/gastos" element={<Expenses />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/ajustes" element={<Settings />} />
        <Route path="*" element={<Home />} />
      </Routes>

      <TabBar onAdd={() => setAdding(true)} />

      {adding && <ExpenseSheet onClose={() => setAdding(false)} />}

      {error && (
        <div className="toast" role="alert">
          <span>{error}</span>
          <button onClick={dismissError}>Ok</button>
        </div>
      )}
    </div>
  )
}
