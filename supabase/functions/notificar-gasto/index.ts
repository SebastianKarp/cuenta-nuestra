/**
 * Manda el aviso al celular del otro cuando anotás un gasto.
 *
 * Corre en Deno, en Supabase. Es la única pieza de la app que vive fuera del
 * navegador, y existe por una razón concreta: una notificación con la app
 * cerrada tiene que salir de un servidor con la clave privada VAPID. El
 * navegador no puede mandársela solo.
 *
 * ESTA FUNCIÓN NO DECIDE NADA. Le pregunta a `push_payload_for_expense()` a
 * quién avisarle, y si esa función devuelve vacío, acá no pasa nada. La regla
 * —un gasto personal no se anuncia jamás— vive en SQL, donde se puede probar
 * (tests/sql.test.ts). Duplicarla en TypeScript sería tener dos versiones de
 * una regla de privacidad, y el día que cambie una, la otra sigue igual.
 *
 * Desplegar:
 *   supabase functions deploy notificar-gasto
 *
 * Secretos que necesita (Edge Functions → Secrets):
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:tu@email)
 *   CRON_SECRET  (una cadena al azar; la usa el cron del recordatorio diario)
 *
 * SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase solo: no hay
 * que pegarlos en ningún lado.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

interface Destinatario {
  target_user: string
  actor_name: string
  description: string
  amount_cents: number
  currency: string
  fx_rate: number
  share_cents: number
  group_name: string
  kind: string
}

/** El formato de plata vive acá, que es donde vive el idioma. */
function plata(cents: number, currency: string): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(cents) / 100)
}

function armarTexto(d: Destinatario): { title: string; body: string } {
  const total = plata(Math.round(d.amount_cents * d.fx_rate), d.currency)

  if (d.kind === 'loan') {
    return {
      title: `${d.actor_name} anotó un préstamo`,
      body: `${d.description} · ${total}`,
    }
  }

  const parte = plata(Math.round(d.share_cents * d.fx_rate), d.currency)
  return {
    title: `${d.actor_name} anotó un gasto`,
    body: `${d.description} · ${total} · te toca ${parte}`,
  }
}

/**
 * Manda un aviso a todos los aparatos de una persona.
 *
 * Devuelve tambien las direcciones vencidas: el navegador da de baja una
 * suscripcion cuando desinstalan la app o limpian los datos, y guardarlas para
 * siempre seria acumular basura que falla en cada gasto.
 */
async function mandarA(
  admin: ReturnType<typeof createClient>,
  userId: string,
  texto: { title: string; body: string },
): Promise<{ enviados: number; vencidas: string[] }> {
  const { data: subs } = await admin
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('user_id', userId)

  let enviados = 0
  const vencidas: string[] = []
  const payload = JSON.stringify({ ...texto, url: '/gastos' })

  for (const sub of (subs ?? []) as { endpoint: string; p256dh: string; auth: string }[]) {
    try {
      // generateRequestDetails arma el cifrado y las cabeceras, y el envio lo
      // hace fetch. El cliente HTTP de Node no esta del todo en Deno, y este
      // camino evita depender de el.
      const detalle = webpush.generateRequestDetails(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { TTL: 60 * 60 * 12 },
      )

      const res = await fetch(detalle.endpoint, {
        method: 'POST',
        headers: detalle.headers as Record<string, string>,
        body: detalle.body as BodyInit,
      })

      if (res.ok) {
        enviados += 1
      } else if (res.status === 404 || res.status === 410) {
        vencidas.push(sub.endpoint)
      } else {
        // 403 casi siempre significa que la clave VAPID publica con la que se
        // suscribio el telefono no es la misma que la privada de aca.
        console.error('push fallo', res.status, await res.text())
      }
    } catch (e) {
      console.error('push fallo', (e as Error).message)
    }
  }

  console.log(`aviso a ${userId}: ${subs?.length ?? 0} aparato(s), ${enviados} enviado(s)`)
  return { enviados, vencidas }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  const responder = (status: number, cuerpo: Record<string, unknown>) =>
    new Response(JSON.stringify(cuerpo), {
      status,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })

  try {
    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:hola@cuenta-nuestra.app'
    if (!vapidPublic || !vapidPrivate) {
      return responder(500, { error: 'Faltan las claves VAPID en los secretos de la función.' })
    }

    const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    /**
     * El recordatorio diario lo dispara el cron, que no tiene sesión de nadie:
     * manda solo la anon key, y con eso `auth.getUser()` no devuelve usuario.
     * Por eso este camino se autoriza con una llave propia, ANTES de mirar la
     * sesión — si no, el cron chocaría contra el 401 de más abajo.
     *
     * La comparación es contra un secreto de la función. Sin ese header, esta
     * rama no existe para nadie.
     */
    const cronSecret = Deno.env.get('CRON_SECRET')
    const secretoRecibido = req.headers.get('x-cron-secret')

    /**
     * Un pedido con el header puesto pero mal solo puede venir del cron. Sin
     * esta linea, ese caso se va por el camino de usuario y sale como un 401
     * mudo: en los logs no queda NADA, y "no llego el recordatorio" se vuelve
     * indistinguible de "el cron todavia no corrio".
     *
     * No se registra el valor recibido, obviamente: es un secreto.
     */
    if (secretoRecibido && secretoRecibido !== cronSecret) {
      console.error(
        cronSecret
          ? 'x-cron-secret no coincide con CRON_SECRET. Revisa que el header del cron tenga el VALOR del secreto, no su nombre.'
          : 'Llego un x-cron-secret pero la funcion no tiene configurado CRON_SECRET en sus secretos.',
      )
      return responder(401, { error: 'Secreto del cron incorrecto.' })
    }

    if (cronSecret && secretoRecibido === cronSecret) {
      webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate)
      const db = admin()

      // claim_reminder_targets marca mientras devuelve: si esto corriera dos
      // veces seguidas, la segunda no encuentra a nadie.
      const { data: aRecordar, error: errRec } = await db.rpc('claim_reminder_targets')
      if (errRec) return responder(500, { error: errRec.message })

      const objetivos = (aRecordar ?? []) as { target_user: string }[]
      let mandados = 0
      for (const o of objetivos) {
        const r = await mandarA(db, o.target_user, {
          title: '¿Anotaste lo de hoy?',
          body: 'Hoy no cargaste ningún gasto compartido.',
        })
        mandados += r.enviados
        if (r.vencidas.length > 0) await db.from('push_subscriptions').delete().in('endpoint', r.vencidas)
      }

      console.log(`recordatorios: ${objetivos.length} persona(s), ${mandados} aviso(s)`)
      return responder(200, { recordatorios: objetivos.length, enviados: mandados })
    }

    // Quién llama. Se resuelve con SU token, no con el de servicio: es lo único
    // que prueba que el pedido lo hizo esa persona y no cualquiera con la URL.
    const authHeader = req.headers.get('Authorization') ?? ''
    const comoUsuario = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: userData } = await comoUsuario.auth.getUser()
    const actor = userData.user?.id
    if (!actor) return responder(401, { error: 'Sin sesión.' })

    const { expenseId, prueba } = (await req.json()) as { expenseId?: string; prueba?: boolean }
    if (!expenseId && !prueba) return responder(400, { error: 'Falta expenseId.' })

    // De acá en adelante hace falta leer las suscripciones del OTRO, que su
    // policy nos esconde con razón. Es el único lugar de todo el proyecto donde
    // corresponde usar la clave de servicio.
    const db = admin()

    // Antes de cualquier envio, prueba incluida.
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate)

    /**
     * El modo prueba se avisa a UNO MISMO. No pasa por
     * push_payload_for_expense porque no hay ningun gasto de por medio, y por
     * eso mismo no puede filtrar nada de nadie: el unico destinatario posible
     * es quien apreto el boton.
     *
     * Existe porque sin esto, probar los avisos necesita dos personas, dos
     * telefonos y un gasto de verdad. Asi es un toque.
     */
    if (prueba) {
      const enviadosPrueba = await mandarA(db, actor, {
        title: 'Probando los avisos',
        body: 'Si ves esto en la pantalla de bloqueo, funciona.',
      })
      return responder(200, { enviados: enviadosPrueba.enviados, vencidas: enviadosPrueba.vencidas.length })
    }

    const { data: destinos, error } = await db.rpc('push_payload_for_expense', {
      p_expense_id: expenseId,
      p_actor: actor,
    })
    if (error) return responder(500, { error: error.message })

    const filas = (destinos ?? []) as Destinatario[]
    // Vacío es el caso normal de un gasto personal. No es un error.
    if (filas.length === 0) {
      console.log('nada que avisar: personal, borrado, o el actor no lo anoto')
      return responder(200, { enviados: 0, motivo: 'nada que avisar' })
    }

    let enviados = 0
    const vencidas: string[] = []

    for (const fila of filas) {
      const r = await mandarA(db, fila.target_user, armarTexto(fila))
      enviados += r.enviados
      vencidas.push(...r.vencidas)
    }

    if (vencidas.length > 0) {
      await db.from('push_subscriptions').delete().in('endpoint', vencidas)
    }

    await db
      .from('push_subscriptions')
      .update({ last_used_at: new Date().toISOString() })
      .in(
        'user_id',
        filas.map((f) => f.target_user),
      )

    return responder(200, { enviados, vencidas: vencidas.length })
  } catch (e) {
    // Que falle un aviso no puede romper nada del lado del que anotó: el gasto
    // ya está guardado. Se registra y se devuelve un error tranquilo.
    console.error(e)
    return responder(500, { error: (e as Error).message })
  }
})
