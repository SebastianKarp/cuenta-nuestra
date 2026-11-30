import { NavLink } from 'react-router-dom'

const iconProps = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} aria-hidden="true">
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5.5 9.5V20h13V9.5" />
    </svg>
  )
}

function ListIcon() {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} aria-hidden="true">
      <path d="M8 6h12M8 12h12M8 18h12" />
      <circle cx="4" cy="6" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="18" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  )
}

function ChartIcon() {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} aria-hidden="true">
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  )
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5" />
    </svg>
  )
}

export function TabBar({ onAdd }: { onAdd: () => void }) {
  const tab = ({ isActive }: { isActive: boolean }) => `tab${isActive ? ' is-active' : ''}`

  return (
    <nav className="tabbar" aria-label="Secciones">
      <NavLink to="/" end className={tab}>
        <HomeIcon />
        Inicio
      </NavLink>
      <NavLink to="/gastos" className={tab}>
        <ListIcon />
        Gastos
      </NavLink>
      <button className="tab tab-fab" onClick={onAdd} aria-label="Anotar un gasto">
        <span aria-hidden="true">+</span>
      </button>
      <NavLink to="/stats" className={tab}>
        <ChartIcon />
        Stats
      </NavLink>
      <NavLink to="/ajustes" className={tab}>
        <GearIcon />
        Ajustes
      </NavLink>
    </nav>
  )
}
