import { supabase } from './supabase'

/**
 * Los avisos al celular.
 *
 * La suscripción es POR APARATO, no por persona: el celular y la compu son dos
 * direcciones distintas. Por eso apagar los avisos acá es borrar la fila de
 * este aparato, y no hace falta un interruptor aparte — la suscripción es el
 * interruptor.
 *
 * En iPhone esto solo funciona con la app instalada desde el navegador
 * (Compartir → Agregar a inicio). En Android anda igual, instalada o no.
 */

const VAPID_PUBLIC = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export type EstadoAvisos =
  /** El navegador no sabe de esto. iPhone sin instalar cae acá. */
  | 'no-soportado'
  /** Falta configurar la clave VAPID en el proyecto. */
  | 'sin-configurar'
  /** La persona dijo que no. Solo se revierte desde los ajustes del navegador. */
  | 'bloqueado'
  | 'apagado'
  | 'encendido'

/**
 * La clave pública viaja en base64url y `subscribe` la quiere en bytes.
 * Es pública por diseño: identifica al servidor que manda, no da permiso a nada.
 */
function claveABytes(base64url: string): ArrayBuffer {
  const relleno = '='.repeat((4 - (base64url.length % 4)) % 4)
  const base64 = (base64url + relleno).replace(/-/g, '+').replace(/_/g, '/')
  const crudo = atob(base64)
  // Se devuelve el ArrayBuffer y no la vista: `applicationServerKey` acepta
  // los dos, y asi el tipo no depende de que Uint8Array este respaldado por un
  // buffer comun o compartido, que es lo que TypeScript mira.
  const buffer = new ArrayBuffer(crudo.length)
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < crudo.length; i++) bytes[i] = crudo.charCodeAt(i)
  return buffer
}

function haySoporte(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

/**
 * Guarda (o vuelve a guardar) la direccion de este aparato.
 *
 * `upsert` por endpoint: repetirlo no duplica, y por eso se puede llamar sin
 * miedo cada vez que hace falta reparar.
 */
async function guardarSuscripcion(suscripcion: PushSubscription, userId: string): Promise<void> {
  const json = suscripcion.toJSON()
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: suscripcion.endpoint,
      p256dh: json.keys?.['p256dh'] ?? '',
      auth: json.keys?.['auth'] ?? '',
      user_agent: navigator.userAgent.slice(0, 200),
    },
    { onConflict: 'endpoint' },
  )
  if (error) throw error
}

/**
 * En que estado estan los avisos en ESTE aparato.
 *
 * Le pregunta a los dos lados, y esa es toda la gracia: el navegador puede
 * tener la suscripcion y el servidor no tener la fila. Pasa si se cierra la app
 * justo despues de dar el permiso, antes de que termine de guardarse. La
 * pantalla decia "encendido" —porque el navegador decia que si— y no llegaba
 * ningun aviso, que es la peor combinacion posible: todo parece bien y nada
 * funciona.
 *
 * Cuando falta la fila y el navegador si tiene la suscripcion, la vuelve a
 * guardar sola en vez de pedirle a la persona que apague y prenda: el permiso
 * ya esta dado y la suscripcion es valida, no hay nada que preguntar.
 */
export async function estadoAvisos(): Promise<EstadoAvisos> {
  if (!haySoporte()) return 'no-soportado'
  if (!VAPID_PUBLIC) return 'sin-configurar'
  if (Notification.permission === 'denied') return 'bloqueado'

  const registro = await navigator.serviceWorker.getRegistration()
  const suscripcion = await registro?.pushManager.getSubscription()
  if (!suscripcion) return 'apagado'

  try {
    const { data, error } = await supabase
      .from('push_subscriptions')
      .select('id')
      .eq('endpoint', suscripcion.endpoint)
      .maybeSingle()

    // Sin red no se puede preguntar. Nos quedamos con lo que dice el navegador:
    // decirle "apagado" a alguien que los tiene encendidos, y que ademas no
    // puede arreglarlo sin conexion, seria la misma mentira al reves.
    if (error) return 'encendido'
    if (data) return 'encendido'

    const { data: sesion } = await supabase.auth.getSession()
    const userId = sesion.session?.user.id
    if (!userId) return 'apagado'

    await guardarSuscripcion(suscripcion, userId)
    return 'encendido'
  } catch {
    return 'encendido'
  }
}

/**
 * Pide el permiso y guarda la dirección de este aparato.
 *
 * Devuelve el estado en el que quedó, no un booleano: "no se pudo" tiene tres
 * motivos distintos y la pantalla necesita saber cuál para decir algo útil.
 */
export async function encenderAvisos(userId: string): Promise<EstadoAvisos> {
  if (!haySoporte()) return 'no-soportado'
  if (!VAPID_PUBLIC) return 'sin-configurar'

  // El navegador solo abre este cartel si viene de un toque de la persona.
  const permiso = await Notification.requestPermission()
  if (permiso !== 'granted') return permiso === 'denied' ? 'bloqueado' : 'apagado'

  const registro = await navigator.serviceWorker.ready
  const suscripcion =
    (await registro.pushManager.getSubscription()) ??
    (await registro.pushManager.subscribe({
      // Obligatorio en todos los navegadores: cada aviso que llega tiene que
      // mostrarse. No se pueden mandar avisos silenciosos.
      userVisibleOnly: true,
      applicationServerKey: claveABytes(VAPID_PUBLIC),
    }))

  await guardarSuscripcion(suscripcion, userId)
  return 'encendido'
}

export async function apagarAvisos(): Promise<EstadoAvisos> {
  const registro = await navigator.serviceWorker.getRegistration()
  const suscripcion = await registro?.pushManager.getSubscription()
  if (!suscripcion) return 'apagado'

  // Primero la fila y después el navegador: si se corta en el medio, es
  // preferible una fila de menos (deja de avisar, que es lo que se pidió) que
  // una fila viva apuntando a una dirección que ya no existe.
  await supabase.from('push_subscriptions').delete().eq('endpoint', suscripcion.endpoint)
  await suscripcion.unsubscribe()
  return 'apagado'
}

/**
 * Le pide al servidor que avise del gasto recién anotado.
 *
 * No decide nada: manda el id y la función del servidor resuelve si hay que
 * avisar y a quién. Un gasto personal entra por acá igual que cualquier otro y
 * no genera ningún aviso, porque la regla vive en la base.
 *
 * Nunca tira: que falle un aviso no puede ensuciar la pantalla de quien acaba
 * de anotar bien su gasto.
 */
export async function avisarDelGasto(expenseId: string): Promise<void> {
  try {
    await supabase.functions.invoke('notificar-gasto', { body: { expenseId } })
  } catch (e) {
    console.warn('No se pudo avisar del gasto', e)
  }
}

export interface Recordatorio {
  enabled: boolean
  /** Hora local, 0-23. Sin minutos: el cron corre en hora en punto. */
  hour: number
}

/**
 * El recordatorio diario: "¿anotaste lo de hoy?".
 *
 * Solo suena si ese día no anotaste nada compartido. Un recordatorio que suena
 * todos los días a la misma hora, hayas anotado o no, se apaga a la semana.
 */
export async function leerRecordatorio(userId: string): Promise<Recordatorio> {
  const { data } = await supabase
    .from('reminder_prefs')
    .select('enabled, remind_hour')
    .eq('user_id', userId)
    .maybeSingle()

  // Sin fila todavia: apagado, con una hora razonable propuesta.
  return { enabled: data?.enabled ?? false, hour: data?.remind_hour ?? 21 }
}

export async function guardarRecordatorio(userId: string, pref: Recordatorio): Promise<void> {
  const { error } = await supabase.from('reminder_prefs').upsert(
    {
      user_id: userId,
      enabled: pref.enabled,
      remind_hour: pref.hour,
      // El huso lo sabe el navegador y la base no puede adivinarlo. Se manda en
      // cada guardada por si alguien se muda o viaja.
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Argentina/Buenos_Aires',
      // Cambiar la hora tiene que poder volver a avisar hoy: si no, mover el
      // recordatorio a la tarde no hace nada hasta mañana.
      last_reminded_on: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  )
  if (error) throw error
}

/**
 * Se manda un aviso a uno mismo, para probar.
 *
 * Sin esto, comprobar que los avisos andan necesita dos personas, dos teléfonos
 * y un gasto de verdad — y si no llega, no hay forma de saber cuál de los seis
 * pasos falló. Así es un toque, y el número que devuelve dice a cuántos
 * aparatos salió: cero significa que este teléfono no está suscrito, y uno o
 * más, que el problema está del lado del teléfono y no del servidor.
 *
 * A diferencia del aviso de un gasto, este sí tira si falla: lo apretaste vos
 * para averiguar algo, y un botón de prueba que falla en silencio no averigua
 * nada.
 */
export async function probarAviso(): Promise<number> {
  const { data, error } = await supabase.functions.invoke<{ enviados?: number; error?: string }>('notificar-gasto', {
    body: { prueba: true },
  })
  if (error) throw error
  if (data?.error) throw new Error(data.error)
  return data?.enviados ?? 0
}
