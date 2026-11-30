/**
 * Genera los PNG de la PWA sin depender de nada.
 *
 * Instalar una PWA necesita PNG de verdad (192, 512 y una version maskable con
 * margen para que Android la recorte en circulo o en squircle sin comerse el
 * dibujo). Traer sharp o canvas solo para esto son decenas de MB de toolchain
 * nativo; el icono es un rectangulo redondeado y dos medios discos, asi que se
 * rasteriza a mano con supermuestreo y se comprime con el zlib de Node.
 *
 *   npm run icons
 */
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')

// Tinta de fondo y las dos personas: el mismo disco partido que la app usa
// como idea central. Cada mitad es el color de uno.
const BG = [25, 27, 23] // --tinta
const P1 = [124, 120, 224] // --p1, aclarado para leerse sobre tinta
const P2 = [200, 144, 40] // --p2, idem

// ------------------------------------------------------------------ PNG

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buf) {
  let c = -1
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bits por canal
  header[9] = 6 // RGBA
  // Cada scanline lleva adelante su byte de filtro; usamos 0 (sin filtro).
  const raw = Buffer.alloc(height * (width * 4 + 1))
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ------------------------------------------------------------- rasterizado

/** Distancia con signo a un rectangulo redondeado; negativa adentro. */
function sdRoundedRect(px, py, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(px - cx) - (halfW - radius)
  const qy = Math.abs(py - cy) - (halfH - radius)
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
  return outside + Math.min(Math.max(qx, qy), 0) - radius
}

/**
 * El icono: un cuadrado redondeado y un circulo partido al medio por un corte
 * vertical, que es literalmente lo que hace la app.
 *
 * `padding` es la fraccion de margen: 0.10 para el icono normal y 0.20 para el
 * maskable, donde Android recorta hasta un 20% por lado.
 */
function drawIcon(size, { padding, squircleRadius }) {
  const SS = 3 // supermuestreo: 3x3 por pixel alcanza para bordes limpios
  const out = Buffer.alloc(size * size * 4)

  const cx = size / 2
  const cy = size / 2
  const plateHalf = size / 2 - (squircleRadius === null ? 0 : size * 0.045)
  const radius = squircleRadius === null ? 0 : size * squircleRadius

  const circleR = (size / 2) * (1 - padding * 2) * 0.72
  const gap = size * 0.045

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let plate = 0
      let glyphLeft = 0
      let glyphRight = 0

      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS
          const py = y + (sy + 0.5) / SS

          if (sdRoundedRect(px, py, cx, cy, plateHalf, plateHalf, radius) <= 0) plate += 1

          const dist = Math.hypot(px - cx, py - cy)
          if (dist <= circleR) {
            if (px < cx - gap / 2) glyphLeft += 1
            else if (px > cx + gap / 2) glyphRight += 1
          }
        }
      }

      const total = SS * SS
      const plateA = plate / total
      const aIzq = glyphLeft / total
      const aDer = glyphRight / total

      const i = (y * size + x) * 4
      for (let c = 0; c < 3; c++) {
        // Cada mitad lleva su color; el corte del medio deja ver la tinta.
        const tinta = BG[c] * (1 - aIzq - aDer)
        out[i + c] = Math.round(tinta + P1[c] * aIzq + P2[c] * aDer)
      }
      out[i + 3] = Math.round(255 * plateA)
    }
  }

  return encodePng(size, size, out)
}

mkdirSync(OUT_DIR, { recursive: true })

const targets = [
  ['icon-192.png', 192, { padding: 0.1, squircleRadius: 0.22 }],
  ['icon-512.png', 512, { padding: 0.1, squircleRadius: 0.22 }],
  // Maskable: fondo a sangre (sin radio) y dibujo dentro de la zona segura.
  ['icon-maskable-512.png', 512, { padding: 0.2, squircleRadius: null }],
]

for (const [name, size, options] of targets) {
  writeFileSync(join(OUT_DIR, name), drawIcon(size, options))
  console.log(`✓ ${name} (${size}x${size})`)
}
