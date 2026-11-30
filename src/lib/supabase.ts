import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Sin credenciales la app arranca igual y muestra la pantalla de configuracion. */
export const isSupabaseConfigured = Boolean(url && anonKey)

export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'anon-key-placeholder', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'cuenta-nuestra-auth',
  },
  realtime: {
    params: { eventsPerSecond: 5 },
  },
})

/**
 * Saca el texto de cualquier cosa que Supabase considere un error.
 *
 * No alcanza con `instanceof Error`: los errores de autenticacion SI son Error,
 * pero los de la base (PostgrestError) son objetos planos con `message`. Sin
 * este caso, `String(objeto)` devuelve "[object Object]" y el error real queda
 * tapado justo cuando mas se necesita leerlo.
 */
export function messageOf(error: unknown): string {
  if (error === null || error === undefined) return ''
  if (typeof error === 'string') return error
  if (error instanceof Error) return error.message

  if (typeof error === 'object') {
    const o = error as Record<string, unknown>
    const partes = [o['message'], o['details'], o['hint']].filter(
      (p): p is string => typeof p === 'string' && p.length > 0,
    )
    if (partes.length > 0) return partes.join(' · ')
    if (typeof o['code'] === 'string') return `Error ${o['code']}`
    // Un objeto del que no se puede sacar nada legible se devuelve vacio para
    // que el llamador use su texto por defecto. "[object Object]" no le sirve
    // a nadie y ademas esconde que hubo un error.
    return ''
  }

  return String(error)
}

/**
 * Si el error es de red, la operacion se puede reintentar sola; cualquier otro
 * error es un rechazo del servidor y reintentarlo seria un bucle infinito.
 *
 * Se pregunta sobre el ERROR y no sobre el texto que ve el usuario a proposito:
 * atar una decision de reintento a una cadena de la interfaz significa que el
 * dia que alguien le corrige una tilde, la app deja de reintentar y nadie se
 * entera.
 */
export function isNetworkError(error: unknown): boolean {
  return /Failed to fetch|NetworkError|network|ERR_NETWORK|ERR_INTERNET/i.test(messageOf(error))
}

/** Los mensajes crudos de Postgres no son para leer en un celular. */
export function friendlyError(error: unknown): string {
  const message = messageOf(error)

  if (isNetworkError(error)) {
    return 'No hay conexión. Lo guardamos y se sincroniza solo cuando vuelva.'
  }
  if (/Invalid login credentials/i.test(message)) {
    return 'Email o contraseña incorrectos.'
  }
  // Configuracion del proyecto, no error de quien lo usa: el mensaje dice
  // exactamente donde tocar en vez de dejar a alguien probando contraseñas.
  if (/signups? (are )?disabled|Signups not allowed/i.test(message)) {
    return 'El registro por email está apagado en Supabase. Activalo en Authentication → Sign In / Providers → Email.'
  }
  if (/Email logins are disabled|provider is not enabled/i.test(message)) {
    return 'El proveedor de Email está desactivado en Supabase. Activalo en Authentication → Sign In / Providers.'
  }
  if (/Email not confirmed/i.test(message)) {
    return 'Falta confirmar el email. Buscá el mail de Supabase, o apagá "Confirm email" mientras probás.'
  }
  if (/rate limit|only request this after/i.test(message)) {
    return 'Demasiados intentos seguidos. Esperá un minuto y probá de nuevo.'
  }
  if (/User already registered/i.test(message)) {
    return 'Ese email ya tiene cuenta. Entrá con tu contraseña.'
  }
  if (/Password should be at least/i.test(message)) {
    return 'La contraseña necesita al menos 6 caracteres.'
  }
  if (/duplicate key|already exists/i.test(message)) {
    return 'Eso ya estaba cargado.'
  }
  if (/row-level security|42501|No pertenecemos/i.test(message)) {
    return 'No tenés permiso para eso.'
  }
  if (/Las partes suman/i.test(message)) {
    return 'El reparto no cierra con el total del gasto.'
  }
  // La base rechaza un gasto personal que no sea entero de quien lo anota. La
  // app no deja llegar a eso, pero si algun dia llega, el mensaje tiene que
  // explicar la regla y no decir "no tenes permiso".
  if (/gasto personal/i.test(message)) {
    return 'Un gasto personal es tuyo entero: lo ponés vos y no se divide.'
  }
  // Los mensajes de nuestras propias funciones ya vienen escritos para leer.
  return message || 'Algo salió mal.'
}
