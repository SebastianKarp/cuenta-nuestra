/**
 * Elección de tema.
 *
 * El sistema operativo decide bien casi siempre, pero "casi" no alcanza: hay
 * quien tiene el celular en oscuro todo el día y igual quiere leer las cuentas
 * sobre papel claro. Por eso la app respeta al sistema por defecto y deja
 * anularlo.
 *
 * El valor vive en localStorage y no en la base: es una preferencia de este
 * aparato, no de la persona. El mismo usuario puede querer claro en el celular
 * y oscuro en la compu, y nadie quiere que el teléfono del otro cambie de color
 * porque uno tocó un botón.
 *
 * OJO: la clave y los colores están duplicados en el script inline de
 * index.html, que corre antes del primer pintado para que no haya un flash
 * blanco al abrir. Si cambian acá, cambian allá.
 */
export type Tema = 'auto' | 'claro' | 'oscuro'

const CLAVE = 'cuenta.tema'

/** Los mismos valores que `--papel` en styles.css, para la barra del sistema. */
const PAPEL_CLARO = '#efede6'
const PAPEL_OSCURO = '#201e1a'

function esTema(valor: unknown): valor is Tema {
  return valor === 'auto' || valor === 'claro' || valor === 'oscuro'
}

export function leerTema(): Tema {
  try {
    const guardado = localStorage.getItem(CLAVE)
    return esTema(guardado) ? guardado : 'auto'
  } catch {
    // Modo incógnito o storage bloqueado: seguimos al sistema y listo.
    return 'auto'
  }
}

/** Qué se ve en pantalla, ya resuelto el 'auto'. */
export function temaEfectivo(tema: Tema): 'claro' | 'oscuro' {
  if (tema !== 'auto') return tema
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro'
}

export function aplicarTema(tema: Tema): void {
  const raiz = document.documentElement
  if (tema === 'auto') raiz.removeAttribute('data-theme')
  else raiz.setAttribute('data-theme', tema === 'oscuro' ? 'dark' : 'light')

  // La barra de estado del celular tiene que acompañar al fondo; si no, queda
  // una franja clara arriba de una app oscura.
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', temaEfectivo(tema) === 'oscuro' ? PAPEL_OSCURO : PAPEL_CLARO)
}

export function guardarTema(tema: Tema): void {
  try {
    if (tema === 'auto') localStorage.removeItem(CLAVE)
    else localStorage.setItem(CLAVE, tema)
  } catch {
    // Que no se guarde la preferencia no es motivo para no aplicarla ahora.
  }
  aplicarTema(tema)
}
