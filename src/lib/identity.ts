import type { UUID } from './types'

/**
 * A cada persona le corresponde un color, y es el mismo en toda la app: en la
 * balanza, en el punto de quien pagó, en las barras de las estadísticas y en el
 * editor de reparto.
 *
 * El color dice QUIÉN, nunca si algo está bien o mal. En una cuenta de a dos no
 * hay un lado bueno: que te deban no es ganar. Por eso no hay verde ni rojo en
 * el balance — el rojo queda reservado para lo que de verdad es un problema.
 *
 * La asignación se calcula ordenando los ids, no por el orden en que llegan de
 * la base: así los dos celulares le ponen el mismo color a la misma persona.
 */
export function personIndex(memberIds: UUID[], userId: UUID): number {
  const ordenados = [...memberIds].sort()
  const i = ordenados.indexOf(userId)
  return i < 0 ? 0 : i % 2
}

/** Variable CSS del color de esa persona. */
export function personColor(index: number): string {
  return index === 0 ? 'var(--p1)' : 'var(--p2)'
}

/** Versión tenue, para fondos. */
export function personTint(index: number): string {
  return index === 0 ? 'var(--p1-suave)' : 'var(--p2-suave)'
}

/** Devuelve una función que resuelve el color de cualquier miembro. */
export function makeColorFor(memberIds: UUID[]): (id: UUID) => string {
  const ordenados = [...memberIds].sort()
  return (id: UUID) => personColor(Math.max(0, ordenados.indexOf(id)) % 2)
}
