/**
 * Cache local y cola de salida.
 *
 * Dos cosas que una app de gastos necesita si o si en un celular:
 *   1. Abrir y mostrar el balance al instante, sin esperar la red.
 *   2. Dejar cargar un gasto en la fila del super, sin señal, y que llegue solo.
 *
 * Se usa localStorage y no IndexedDB a proposito: el volumen de una pareja son
 * unos pocos miles de gastos (cientos de KB), la API es sincrona -y por lo tanto
 * el primer render no parpadea- y no hay que mantener migraciones de esquema.
 * Si algun dia el snapshot no entra, el lugar a cambiar es este archivo solo.
 */

const PREFIX = 'cuenta-nuestra:'
const SNAPSHOT_VERSION = 1

function key(name: string): string {
  return `${PREFIX}${name}`
}

function safeGet(name: string): string | null {
  try {
    return localStorage.getItem(key(name))
  } catch {
    // Modo privado, cuota llena, o storage bloqueado por el navegador.
    return null
  }
}

function safeSet(name: string, value: string): boolean {
  try {
    localStorage.setItem(key(name), value)
    return true
  } catch {
    return false
  }
}

function safeRemove(name: string): void {
  try {
    localStorage.removeItem(key(name))
  } catch {
    /* nada que hacer */
  }
}

// ------------------------------------------------------------------ snapshot

export interface Snapshot<T> {
  version: number
  savedAt: string
  data: T
}

export function readSnapshot<T>(groupId: string): T | null {
  const raw = safeGet(`snapshot:${groupId}`)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Snapshot<T>
    if (parsed.version !== SNAPSHOT_VERSION) return null
    return parsed.data
  } catch {
    return null
  }
}

export function writeSnapshot<T>(groupId: string, data: T): void {
  const payload: Snapshot<T> = { version: SNAPSHOT_VERSION, savedAt: new Date().toISOString(), data }
  safeSet(`snapshot:${groupId}`, JSON.stringify(payload))
}

export function clearSnapshots(): void {
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(`${PREFIX}snapshot:`)) localStorage.removeItem(k)
    }
  } catch {
    /* nada que hacer */
  }
}

// ------------------------------------------------------------------- outbox

export type OutboxKind = 'create_expense' | 'update_expense' | 'delete_expense' | 'settle_up'

export interface OutboxItem {
  /** Igual al client_key del gasto: reintentar nunca duplica. */
  id: string
  kind: OutboxKind
  /** Argumentos tal cual se le pasan al RPC. */
  args: Record<string, unknown>
  queuedAt: string
  attempts: number
  lastError?: string
}

export function readOutbox(): OutboxItem[] {
  const raw = safeGet('outbox')
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as OutboxItem[]) : []
  } catch {
    return []
  }
}

export function writeOutbox(items: OutboxItem[]): void {
  safeSet('outbox', JSON.stringify(items))
}

export function enqueue(item: OutboxItem): OutboxItem[] {
  const items = readOutbox()
  // El id es la clave de idempotencia: si ya estaba encolado, se pisa.
  const next = [...items.filter((i) => i.id !== item.id), item]
  writeOutbox(next)
  return next
}

export function dequeue(id: string): OutboxItem[] {
  const next = readOutbox().filter((i) => i.id !== id)
  writeOutbox(next)
  return next
}

// ----------------------------------------------------------------- preferencias

export function readPref<T>(name: string, fallback: T): T {
  const raw = safeGet(`pref:${name}`)
  if (raw === null) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function writePref(name: string, value: unknown): void {
  safeSet(`pref:${name}`, JSON.stringify(value))
}

export function clearPref(name: string): void {
  safeRemove(`pref:${name}`)
}
