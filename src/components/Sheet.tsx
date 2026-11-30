import { useEffect, useRef, type ReactNode } from 'react'

interface SheetProps {
  title: string
  onClose: () => void
  children: ReactNode
  action?: ReactNode
}

/**
 * Hoja modal que sube desde abajo, que es donde llega el pulgar.
 * Cierra con Escape, con el boton y tocando fuera, y devuelve el foco
 * al elemento que la abrio.
 */
export function Sheet({ title, onClose, children, action }: SheetProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const openerRef = useRef<Element | null>(null)

  useEffect(() => {
    openerRef.current = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)

    panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()

    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
      if (openerRef.current instanceof HTMLElement) openerRef.current.focus()
    }
  }, [onClose])

  return (
    <div
      className="sheet-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={panelRef}>
        <div className="sheet-grab" />
        <div className="sheet-head">
          <h2>{title}</h2>
          {action ?? (
            <button className="btn btn-quiet btn-sm" onClick={onClose}>
              Cerrar
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  )
}
