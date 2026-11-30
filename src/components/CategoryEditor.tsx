import { useState } from 'react'
import {
  buscarEmojis,
  GRUPOS_EMOJI,
  normalizarNombre,
  primerSimbolo,
  validarCategoria,
  type OpcionEmoji,
} from '../lib/categories'
import type { Category, UUID } from '../lib/types'
import { useApp } from '../store/AppContext'

interface CategoryEditorProps {
  inicial?: { name: string; emoji: string }
  /** Al editar una categoría, ella misma no cuenta como nombre repetido. */
  exceptoId?: UUID
  textoGuardar: string
  onGuardar: (borrador: { name: string; emoji: string }) => Promise<void>
  /**
   * Qué hacer si el nombre ya existe. Al anotar un gasto conviene usar esa en
   * vez de frenar a la persona con un error: lo que quería era esa categoría.
   */
  onUsarExistente?: (existente: Category) => void
  onCancelar: () => void
  /** Solo al editar una existente. Va acá adentro y no en la lista, para no
   *  poner un botón que saca cosas al lado de cada fila. */
  onArchivar?: () => void
}

const MENSAJES = {
  'sin-nombre': 'Ponele un nombre.',
  'muy-largo': 'El nombre puede tener hasta 40 letras.',
  'sin-emoji': 'Elegí un emoji.',
} as const

/**
 * Crear o editar una categoría: un emoji y un nombre.
 *
 * El emoji no es decoración: es lo que se reconoce de un vistazo en la lista de
 * gastos y en el gráfico, antes de leer. Por eso es obligatorio y va primero.
 */
export function CategoryEditor({
  inicial,
  exceptoId,
  textoGuardar,
  onGuardar,
  onUsarExistente,
  onCancelar,
  onArchivar,
}: CategoryEditorProps) {
  const { categories, updateCategory } = useApp()
  const [emoji, setEmoji] = useState(inicial?.emoji ?? '')
  const [nombre, setNombre] = useState(inicial?.name ?? '')
  const [busqueda, setBusqueda] = useState('')
  /**
   * Si la persona ya eligió un ícono, el nombre deja de proponerle otro.
   * Sin esto, escribir "Carnicería del barrio" cambiaría el ícono en cada letra
   * y pisaría el que había elegido a mano.
   */
  const [elegidoAMano, setElegidoAMano] = useState(Boolean(inicial?.emoji))
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [repetida, setRepetida] = useState<Category | null>(null)

  async function guardar() {
    setError(null)
    setRepetida(null)
    const borrador = { name: normalizarNombre(nombre), emoji: primerSimbolo(emoji) }
    const v = validarCategoria(categories, borrador, exceptoId)

    if (!v.ok) {
      if (v.error === 'repetido' && v.existente) return setRepetida(v.existente)
      return setError(MENSAJES[v.error as keyof typeof MENSAJES])
    }

    setGuardando(true)
    try {
      await onGuardar(borrador)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally {
      setGuardando(false)
    }
  }

  /** Una archivada con ese nombre se restaura en vez de duplicarse. */
  async function restaurar(c: Category) {
    setGuardando(true)
    try {
      await updateCategory(c.id, { is_archived: false })
      onUsarExistente?.(c)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo restaurar.')
    } finally {
      setGuardando(false)
    }
  }

  /** null = no se está buscando y se ven todos, agrupados. */
  const resultados = busqueda.trim() ? buscarEmojis(busqueda) : null

  const boton = (o: OpcionEmoji) => (
    <button
      key={o.emoji}
      type="button"
      className="emoji-btn"
      aria-pressed={emoji === o.emoji}
      aria-label={o.nombre}
      title={o.nombre}
      onClick={() => {
        setEmoji(o.emoji)
        setElegidoAMano(true)
      }}
    >
      {o.emoji}
    </button>
  )

  return (
    <div className="card" style={{ background: 'var(--hueco)', padding: 14, borderRadius: 'var(--r2)' }}>
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        <input
          className="input"
          aria-label="Emoji de la categoría"
          placeholder="🙂"
          value={emoji}
          onChange={(e) => {
            setEmoji(primerSimbolo(e.target.value) || e.target.value)
            setElegidoAMano(true)
          }}
          style={{ width: 56, textAlign: 'center', fontSize: 22, padding: '8px 0' }}
        />
        <input
          className="input"
          data-autofocus
          aria-label="Nombre de la categoría"
          placeholder="Ej: Ropa"
          maxLength={40}
          value={nombre}
          onChange={(e) => {
            const valor = e.target.value
            setNombre(valor)
            setRepetida(null)
            // Escribís "Verdulería" y aparece 🥦 sin hacer nada más.
            if (!elegidoAMano) {
              const propuesto = buscarEmojis(valor)[0]
              if (propuesto) setEmoji(propuesto.emoji)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void guardar()
          }}
          style={{ flex: 1 }}
        />
      </div>

      {/*
        La grilla de íconos, con buscador. Abrir el teclado de emojis del
        teléfono y encontrar el de la carnicería entre tres mil es peor que
        tener noventa bien elegidos con su nombre en castellano.
      */}
      <input
        className="input"
        type="search"
        aria-label="Buscar ícono"
        placeholder="Buscar ícono: carnicería, nafta, perro…"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        style={{ marginTop: 10 }}
      />

      <div className="emoji-grid-wrap">
        {resultados ? (
          resultados.length > 0 ? (
            <div className="emoji-grid">{resultados.map(boton)}</div>
          ) : (
            <p className="hint" style={{ margin: '10px 2px' }}>
              No hay ninguno con ese nombre. Podés escribir el emoji a mano en el casillero de arriba.
            </p>
          )
        ) : (
          GRUPOS_EMOJI.map((g) => (
            <div key={g.grupo}>
              <div className="eyebrow" style={{ margin: '10px 0 4px' }}>
                {g.grupo}
              </div>
              <div className="emoji-grid">{g.opciones.map(boton)}</div>
            </div>
          ))
        )}
      </div>

      {repetida && (
        <div style={{ marginTop: 12 }}>
          <p className="hint" style={{ margin: '0 0 8px' }}>
            {repetida.is_archived
              ? `Ya existe "${repetida.name}", archivada. Restaurarla recupera también sus gastos viejos.`
              : `Ya existe "${repetida.name}".`}
          </p>
          <div className="row" style={{ gap: 8 }}>
            {repetida.is_archived ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={guardando}
                onClick={() => void restaurar(repetida)}
              >
                Restaurarla
              </button>
            ) : (
              onUsarExistente && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onUsarExistente(repetida)}>
                  Usar {repetida.emoji} {repetida.name}
                </button>
              )
            )}
          </div>
        </div>
      )}

      {error && <p className="error-text">{error}</p>}

      {/*
        Siempre visibles: con un nombre repetido la salida puede ser cambiar el
        nombre, restaurar la archivada, o simplemente cancelar. Esconder los
        botones dejaba a alguien sin forma de salir.
      */}
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        {!repetida && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void guardar()} disabled={guardando}>
            {guardando ? 'Guardando...' : textoGuardar}
          </button>
        )}
        <button type="button" className="btn btn-quiet btn-sm" onClick={onCancelar} disabled={guardando}>
          Cancelar
        </button>
        {onArchivar && (
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            style={{ marginLeft: 'auto' }}
            onClick={onArchivar}
            disabled={guardando}
          >
            Archivar
          </button>
        )}
      </div>
    </div>
  )
}
