import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { aplicarTema, leerTema } from './lib/theme'
import { AppProvider } from './store/AppContext'
import { DemoProvider } from './store/DemoProvider'
import './styles.css'

registerSW({ immediate: true })

// El script inline de index.html ya pinto el tema al abrir. Esto solo cubre el
// caso de que el celular cambie de claro a oscuro con la app abierta (por
// horario o por bateria) y estemos siguiendo al sistema.
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (leerTema() === 'auto') aplicarTema('auto')
})

const container = document.getElementById('root')
if (!container) throw new Error('Falta el nodo #root')

// VITE_DEMO=1 alimenta la app con datos de ejemplo en memoria, sin tocar la red.
const Provider = import.meta.env.VITE_DEMO === '1' ? DemoProvider : AppProvider

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <Provider>
        <App />
      </Provider>
    </BrowserRouter>
  </StrictMode>,
)
