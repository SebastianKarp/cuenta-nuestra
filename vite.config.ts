import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      workbox: {
        // La app carga de la cache al instante y sincroniza contra Supabase por detras.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Workbox escribe su service worker solo, asi que el codigo de las
        // notificaciones va en un archivo aparte que se importa. Editar a mano
        // el archivo generado se perderia en el proximo build.
        importScripts: ['/push-sw.js'],
        navigateFallbackDenylist: [/^\/auth\//],
        runtimeCaching: [
          {
            // Nunca cacheamos respuestas de la API: los datos vienen del cache local
            // de la app (IndexedDB) y del canal realtime, no del service worker.
            urlPattern: ({ url }) => url.pathname.startsWith('/rest/v1') || url.pathname.startsWith('/auth/v1'),
            handler: 'NetworkOnly',
          },
        ],
      },
      manifest: {
        name: 'Cuenta Nuestra',
        short_name: 'Cuenta',
        description: 'Gastos compartidos, sin discusiones a fin de mes.',
        lang: 'es-AR',
        theme_color: '#efede6',
        background_color: '#efede6',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        categories: ['finance', 'productivity'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        // Separamos las dependencias del codigo de la app: al publicar un cambio,
        // el celular vuelve a bajar unos pocos KB y no todo el bundle otra vez.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
  server: { port: 5173, host: true },
})
