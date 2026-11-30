import { useState } from 'react'
import type { UUID } from '../lib/types'
import { useApp } from '../store/AppContext'
import { CategoryEditor } from './CategoryEditor'

/**
 * Las categorías del grupo, en Ajustes.
 *
 * Son compartidas: si uno crea "Ropa", el otro la ve al instante. Tiene sentido
 * porque el gráfico de "En qué se va la plata" es de los dos, y dos listas de
 * categorías distintas lo partirían al medio.
 *
 * No hay botón de borrar, a propósito. Borrar una categoría deja todos sus
 * gastos sin categoría —el problema que esto viene a resolver— y encima sin
 * forma de saber cuáles eran. Archivar la saca de la lista para elegir y deja
 * los gastos viejos exactamente donde estaban, con su nombre en el gráfico.
 */
export function CategorySettings() {
  const { categories, expenses, addCategory, updateCategory } = useApp()
  const [creando, setCreando] = useState(false)
  const [editandoId, setEditandoId] = useState<UUID | null>(null)
  const [verArchivadas, setVerArchivadas] = useState(false)

  const activas = categories.filter((c) => !c.is_archived)
  const archivadas = categories.filter((c) => c.is_archived)

  // Cuántos gastos tiene cada una: sirve para decidir qué archivar sin miedo.
  const usos = new Map<UUID, number>()
  for (const e of expenses) {
    if (e.deleted_at || !e.category_id) continue
    usos.set(e.category_id, (usos.get(e.category_id) ?? 0) + 1)
  }

  return (
    <section className="card">
      <div className="row-between" style={{ marginBottom: 4 }}>
        <h2 className="section-title" style={{ margin: 0 }}>
          Categorías
        </h2>
        {!creando && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setEditandoId(null)
              setCreando(true)
            }}
          >
            + Nueva
          </button>
        )}
      </div>

      <p className="hint" style={{ margin: '0 0 12px' }}>
        Son de los dos. Si una no se usa, archivala: desaparece de la lista para elegir y sus gastos viejos quedan donde
        estaban.
      </p>

      {creando && (
        <div style={{ marginBottom: 12 }}>
          <CategoryEditor
            textoGuardar="Crear"
            onGuardar={async ({ name, emoji }) => {
              await addCategory(name, emoji)
              setCreando(false)
            }}
            onUsarExistente={() => setCreando(false)}
            onCancelar={() => setCreando(false)}
          />
        </div>
      )}

      <div>
        {activas.map((c) =>
          editandoId === c.id ? (
            <div key={c.id} style={{ padding: '8px 0' }}>
              <CategoryEditor
                inicial={{ name: c.name, emoji: c.emoji }}
                exceptoId={c.id}
                textoGuardar="Guardar"
                onGuardar={async (cambios) => {
                  await updateCategory(c.id, cambios)
                  setEditandoId(null)
                }}
                onCancelar={() => setEditandoId(null)}
                onArchivar={() => {
                  void updateCategory(c.id, { is_archived: true })
                  setEditandoId(null)
                }}
              />
            </div>
          ) : (
            // La fila entera se toca, como en el desglose de categorías: dos
            // botones de texto por fila se comían el ancho y partían los
            // nombres a la mitad ("Comida / afuera").
            <button
              key={c.id}
              type="button"
              className="cat-row"
              aria-label={`Editar ${c.name}`}
              onClick={() => {
                setCreando(false)
                setEditandoId(c.id)
              }}
            >
              <span aria-hidden="true" className="cat-row-emoji">
                {c.emoji}
              </span>
              <span className="cat-row-name">{c.name}</span>
              <span className="hint cat-row-count">
                {usos.get(c.id) ?? 0} {(usos.get(c.id) ?? 0) === 1 ? 'gasto' : 'gastos'}
              </span>
              <span className="bar-chevron" aria-hidden="true">
                ›
              </span>
            </button>
          ),
        )}
      </div>

      {archivadas.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <button className="btn btn-quiet btn-sm" onClick={() => setVerArchivadas(!verArchivadas)}>
            {verArchivadas ? '− ' : '+ '}Archivadas ({archivadas.length})
          </button>

          {verArchivadas &&
            archivadas.map((c) => (
              <div key={c.id} className="cat-row cat-row-archivada">
                <span aria-hidden="true" className="cat-row-emoji">
                  {c.emoji}
                </span>
                <span className="cat-row-name">{c.name}</span>
                <button
                  className="btn btn-quiet btn-sm"
                  style={{ flex: '0 0 auto' }}
                  onClick={() => void updateCategory(c.id, { is_archived: false })}
                >
                  Restaurar
                </button>
              </div>
            ))}
        </div>
      )}
    </section>
  )
}
