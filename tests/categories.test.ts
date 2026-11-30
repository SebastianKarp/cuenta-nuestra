import { describe, expect, it } from 'vitest'
import {
  buscarEmojis,
  GRUPOS_EMOJI,
  nombreEnUso,
  normalizarNombre,
  primerSimbolo,
  TODOS_LOS_EMOJIS,
  validarCategoria,
} from '../src/lib/categories'
import type { Category } from '../src/lib/types'

function cat(id: string, name: string, extra: Partial<Category> = {}): Category {
  return { id, group_id: 'g1', name, emoji: '💸', color: '#000', sort_order: 0, is_archived: false, ...extra }
}

const LISTA = [cat('1', 'Supermercado'), cat('2', 'Educación'), cat('3', 'Ropa', { is_archived: true })]

describe('los nombres', () => {
  it('se limpian los espacios de más', () => {
    expect(normalizarNombre('  Cuidado   personal ')).toBe('Cuidado personal')
  })

  it('"Educación" y "educacion" son la misma categoría', () => {
    // Si se dejaran pasar las dos, el gráfico mostraría dos barras con el mismo
    // nombre y la plata repartida entre ambas.
    expect(nombreEnUso(LISTA, 'educacion')?.id).toBe('2')
    expect(nombreEnUso(LISTA, '  EDUCACIÓN ')?.id).toBe('2')
  })

  it('encuentra también las archivadas, para ofrecer restaurarlas', () => {
    expect(nombreEnUso(LISTA, 'ropa')?.id).toBe('3')
  })

  it('al renombrar, la propia categoría no cuenta como repetida', () => {
    expect(nombreEnUso(LISTA, 'Educación', '2')).toBeUndefined()
  })

  it('un nombre nuevo no choca con nada', () => {
    expect(nombreEnUso(LISTA, 'Suscripciones')).toBeUndefined()
  })
})

describe('el emoji', () => {
  it('se queda con el primero', () => {
    expect(primerSimbolo('👕 ropa')).toBe('👕')
  })

  it('no corta a la mitad los que ocupan varios caracteres', () => {
    // Con slice(0, 2) estos quedarían rotos: son una sola cosa para quien los ve.
    expect(primerSimbolo('🏋️‍♀️')).toBe('🏋️‍♀️')
    expect(primerSimbolo('🇦🇷')).toBe('🇦🇷')
    expect(primerSimbolo('👩‍👩‍👧')).toBe('👩‍👩‍👧')
  })

  it('vacío es vacío', () => {
    expect(primerSimbolo('   ')).toBe('')
  })
})

describe('validar antes de guardar', () => {
  it('pide nombre', () => {
    expect(validarCategoria(LISTA, { name: '  ', emoji: '👕' })).toMatchObject({ ok: false, error: 'sin-nombre' })
  })

  it('respeta el límite de la base', () => {
    expect(validarCategoria(LISTA, { name: 'x'.repeat(41), emoji: '👕' })).toMatchObject({
      ok: false,
      error: 'muy-largo',
    })
  })

  it('pide un emoji', () => {
    expect(validarCategoria(LISTA, { name: 'Ropa nueva', emoji: '' })).toMatchObject({
      ok: false,
      error: 'sin-emoji',
    })
  })

  it('avisa del repetido y devuelve cuál es', () => {
    const r = validarCategoria(LISTA, { name: 'ROPA', emoji: '👕' })
    expect(r).toMatchObject({ ok: false, error: 'repetido' })
    expect(r.ok === false && r.existente?.is_archived).toBe(true)
  })

  it('una categoría nueva de verdad pasa', () => {
    expect(validarCategoria(LISTA, { name: 'Suscripciones', emoji: '📱' })).toEqual({ ok: true })
  })
})

describe('buscar el ícono', () => {
  /** Lo que la gente escribe de verdad al crear una categoría. */
  const CASOS: [string, string][] = [
    ['carnicería', '🥩'],
    ['carne', '🥩'],
    ['verdulería', '🥦'],
    ['verdura', '🥦'],
    ['mascotas', '🐾'],
    ['perro', '🐶'],
    ['veterinaria', '🩹'],
    ['panadería', '🍞'],
    ['kiosco', '🍫'],
    ['nafta', '⛽'],
    ['colectivo', '🚌'],
    ['expensas', '🏢'],
    ['farmacia', '💊'],
    ['peluquería', '💇'],
    ['gimnasio', '🏋️'],
    ['ropa', '👕'],
    ['mate', '🧉'],
  ]

  it.each(CASOS)('"%s" propone %s', (texto, emoji) => {
    expect(buscarEmojis(texto)[0]?.emoji).toBe(emoji)
  })

  it('no hace falta escribir la palabra entera', () => {
    expect(buscarEmojis('carn')[0]?.emoji).toBe('🥩')
    expect(buscarEmojis('verdu')[0]?.emoji).toBe('🥦')
  })

  it('las tildes y las mayúsculas dan igual', () => {
    expect(buscarEmojis('PELUQUERIA')[0]?.emoji).toBe('💇')
    expect(buscarEmojis('  Música ')[0]?.emoji).toBe('🎵')
  })

  it('busca también por el medio de un nombre de dos palabras', () => {
    expect(buscarEmojis('personal').some((o) => o.emoji === '🧴')).toBe(true)
  })

  it('no busca por el medio de una palabra', () => {
    // "uper" trayendo "supermercado" llenaría la grilla de resultados sin
    // relación con lo que se está escribiendo.
    expect(buscarEmojis('uper')).toEqual([])
    expect(buscarEmojis('rniceria')).toEqual([])
  })

  it('sin texto no propone nada', () => {
    expect(buscarEmojis('   ')).toEqual([])
  })

  it('algo que no existe no devuelve nada', () => {
    expect(buscarEmojis('zzzz')).toEqual([])
  })
})

describe('la lista de íconos', () => {
  it('no tiene ninguno repetido', () => {
    // El mismo dibujo dos veces en la grilla haría que elegir uno u otro sea
    // indistinto, y ocuparía lugar sin agregar opciones.
    const todos = TODOS_LOS_EMOJIS.map((o) => o.emoji)
    expect(new Set(todos).size).toBe(todos.length)
  })

  it('todos tienen un nombre en castellano', () => {
    expect(TODOS_LOS_EMOJIS.every((o) => o.nombre.trim().length > 0)).toBe(true)
  })

  it('todos se pueden encontrar por su propio nombre', () => {
    // Un ícono que la búsqueda no encuentra es un ícono que no existe.
    for (const o of TODOS_LOS_EMOJIS) {
      expect(buscarEmojis(o.nombre).map((x) => x.emoji)).toContain(o.emoji)
    }
  })

  it('cada grupo tiene nombre y opciones', () => {
    expect(GRUPOS_EMOJI.length).toBeGreaterThan(3)
    expect(GRUPOS_EMOJI.every((g) => g.grupo.length > 0 && g.opciones.length > 0)).toBe(true)
  })
})
