/**
 * Lo que hace el service worker cuando llega un aviso.
 *
 * Va aparte del service worker que genera Workbox y se engancha con
 * `workbox.importScripts` (ver vite.config.ts). Workbox escribe su archivo
 * solo, así que meterle código a mano se perdería en el próximo build.
 *
 * Este código corre con la app CERRADA. No hay React, no hay pantalla, no hay
 * a quién avisarle si algo falla: por eso cada paso tiene su salida por
 * defecto en vez de tirar un error.
 */

self.addEventListener('push', (event) => {
  let datos = {}
  try {
    datos = event.data ? event.data.json() : {}
  } catch {
    // Un aviso sin cuerpo legible igual se muestra: que la notificación llegue
    // vacía es mejor que no llegue.
  }

  const title = datos.title || 'Cuenta Nuestra'
  const options = {
    body: datos.body || 'Se anotó un movimiento nuevo.',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    // Un solo aviso por vez en la persiana: si anotan tres seguidos, se
    // reemplaza en vez de apilar tres tarjetas de la misma app.
    tag: 'gasto-nuevo',
    renotify: true,
    data: { url: datos.url || '/' },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const destino = (event.notification.data && event.notification.data.url) || '/'

  event.waitUntil(
    (async () => {
      const abiertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })

      // Si la app ya está abierta se la trae al frente en vez de abrir otra
      // pestaña: dos copias de la misma app confunden y duplican el estado.
      for (const cliente of abiertas) {
        if (new URL(cliente.url).origin === self.location.origin) {
          await cliente.focus()
          if ('navigate' in cliente) await cliente.navigate(destino)
          return
        }
      }

      await self.clients.openWindow(destino)
    })(),
  )
})
