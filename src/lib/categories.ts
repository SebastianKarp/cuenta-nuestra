import type { Category, UUID } from './types'

/**
 * Las categorías las define cada grupo.
 *
 * Las diez que vienen al crear el grupo son un punto de partida, no una lista
 * cerrada. Cuando la que buscás no está, el gasto termina en "Otros" o sin
 * categoría, y el gráfico de "En qué se va la plata" deja de explicar nada: es
 * exactamente lo que pasó con las diez primeras semanas de uso real.
 */

/** Lo mínimo para que dos nombres que se ven iguales no se guarden distinto. */
export function normalizarNombre(nombre: string): string {
  return nombre.trim().replace(/\s+/g, ' ')
}

/**
 * Clave de comparación: sin mayúsculas, sin tildes, sin espacios de más.
 *
 * "Educación", "educacion" y "  EDUCACIÓN " son la misma categoría. Si se
 * dejaran pasar, el gráfico mostraría dos barras con el mismo nombre y la plata
 * repartida entre las dos, que es peor que no tener la categoría.
 */
export function clave(nombre: string): string {
  return normalizarNombre(nombre)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('es-AR')
}

/**
 * La categoría que ya usa ese nombre, si hay una.
 *
 * Incluye las archivadas a propósito: crear "Ropa" cuando hay una "Ropa"
 * archivada dejaría dos, y los gastos viejos en la que nadie ve. Lo correcto es
 * ofrecer restaurarla, y para eso hay que encontrarla.
 */
export function nombreEnUso(categories: Category[], nombre: string, exceptoId?: UUID): Category | undefined {
  const buscada = clave(nombre)
  if (!buscada) return undefined
  return categories.find((c) => c.id !== exceptoId && clave(c.name) === buscada)
}

/**
 * El primer emoji de lo que se escribió.
 *
 * Un emoji puede ocupar varios caracteres —una bandera, un tono de piel, una
 * familia—, así que cortar con \`slice(0, 2)\` rompería muchos a la mitad.
 * Intl.Segmenter corta por lo que una persona ve como UN símbolo.
 */
export function primerSimbolo(texto: string): string {
  const limpio = texto.trim()
  if (!limpio) return ''
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmentos = new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(limpio)
    for (const s of segmentos) return s.segment
  }
  return Array.from(limpio)[0] ?? ''
}

export interface OpcionEmoji {
  emoji: string
  /** Como se llama acá. El buscador mira esto, no un nombre en inglés. */
  nombre: string
  /** Otras formas de pedir lo mismo: "carne" para la carnicería. */
  claves?: string[]
}

/**
 * Los iconos para elegir.
 *
 * Es una lista a mano y no el set entero de Unicode a proposito: entre tres mil
 * emojis no se encuentra nada, y la mitad no tiene nada que ver con un gasto.
 * Estos estan elegidos para lo que se compra en Argentina —carniceria,
 * verduleria, kiosco, mate, colectivo, expensas— y cada uno tiene su nombre en
 * castellano, que es como lo va a buscar quien lo necesite.
 *
 * Ningun emoji esta repetido: si la misma imagen apareciera dos veces en la
 * grilla, elegir una u otra seria indistinto y confuso.
 */
export const GRUPOS_EMOJI: { grupo: string; opciones: OpcionEmoji[] }[] = [
  {
    grupo: 'Comida',
    opciones: [
      { emoji: '🛒', nombre: 'supermercado', claves: ['super', 'compras', 'changuito'] },
      { emoji: '🥩', nombre: 'carnicería', claves: ['carne', 'asado', 'bife'] },
      { emoji: '🥦', nombre: 'verdulería', claves: ['verdura', 'brocoli'] },
      { emoji: '🍎', nombre: 'frutería', claves: ['fruta', 'manzana'] },
      { emoji: '🍞', nombre: 'panadería', claves: ['pan', 'factura'] },
      { emoji: '🧀', nombre: 'fiambrería', claves: ['queso', 'fiambre'] },
      { emoji: '🐟', nombre: 'pescadería', claves: ['pescado'] },
      { emoji: '🥟', nombre: 'empanadas', claves: ['empanada'] },
      { emoji: '🍕', nombre: 'pizza', claves: ['comida afuera', 'delivery'] },
      { emoji: '🍔', nombre: 'hamburguesa', claves: ['burger'] },
      { emoji: '🍣', nombre: 'sushi', claves: ['japones'] },
      { emoji: '🍗', nombre: 'pollo', claves: ['polleria'] },
      { emoji: '🍝', nombre: 'pastas', claves: ['fideos', 'restaurante'] },
      { emoji: '🍦', nombre: 'heladería', claves: ['helado'] },
      { emoji: '🍫', nombre: 'golosinas', claves: ['kiosco', 'chocolate', 'alfajor'] },
      { emoji: '🎂', nombre: 'torta', claves: ['cumpleaños'] },
      { emoji: '☕', nombre: 'café', claves: ['cafeteria', 'desayuno'] },
      { emoji: '🧉', nombre: 'mate', claves: ['yerba'] },
      { emoji: '🍷', nombre: 'vino', claves: ['vinoteca', 'bodega'] },
      { emoji: '🍺', nombre: 'cerveza', claves: ['birra', 'bar'] },
      { emoji: '🥤', nombre: 'bebidas', claves: ['gaseosa'] },
      { emoji: '🧊', nombre: 'hielo', claves: ['soda'] },
    ],
  },
  {
    grupo: 'Casa',
    opciones: [
      { emoji: '🏠', nombre: 'casa', claves: ['hogar'] },
      { emoji: '🏢', nombre: 'expensas', claves: ['edificio', 'consorcio'] },
      { emoji: '🔑', nombre: 'alquiler', claves: ['llave'] },
      { emoji: '🛋️', nombre: 'muebles', claves: ['sillon', 'deco'] },
      { emoji: '🛏️', nombre: 'dormitorio', claves: ['cama', 'colchon'] },
      { emoji: '🧹', nombre: 'limpieza', claves: ['escoba'] },
      { emoji: '🧺', nombre: 'lavandería', claves: ['lavado'] },
      { emoji: '🧻', nombre: 'almacén', claves: ['papel', 'despensa'] },
      { emoji: '🔧', nombre: 'ferretería', claves: ['arreglos', 'herramientas'] },
      { emoji: '🪛', nombre: 'reparaciones', claves: ['service', 'tecnico'] },
      { emoji: '🪴', nombre: 'plantas', claves: ['jardin', 'vivero'] },
      { emoji: '🍽️', nombre: 'bazar', claves: ['platos', 'cocina'] },
    ],
  },
  {
    grupo: 'Servicios',
    opciones: [
      { emoji: '💡', nombre: 'luz', claves: ['electricidad', 'edenor'] },
      { emoji: '🔥', nombre: 'gas', claves: ['metrogas'] },
      { emoji: '🚿', nombre: 'agua', claves: ['aysa'] },
      { emoji: '🌐', nombre: 'internet', claves: ['wifi', 'fibra'] },
      { emoji: '📱', nombre: 'celular', claves: ['telefono', 'linea'] },
      { emoji: '📺', nombre: 'streaming', claves: ['cable', 'netflix', 'suscripciones'] },
      { emoji: '🧾', nombre: 'impuestos', claves: ['abl', 'afip', 'boleta'] },
      { emoji: '🏦', nombre: 'banco', claves: ['comisiones'] },
      { emoji: '💳', nombre: 'tarjeta', claves: ['credito', 'resumen'] },
      { emoji: '🛡️', nombre: 'seguro', claves: ['poliza'] },
    ],
  },
  {
    grupo: 'Transporte',
    opciones: [
      { emoji: '🚌', nombre: 'colectivo', claves: ['sube', 'bondi'] },
      { emoji: '🚇', nombre: 'subte', claves: ['tren'] },
      { emoji: '🚕', nombre: 'taxi', claves: ['uber', 'cabify', 'remis'] },
      { emoji: '🚗', nombre: 'auto', claves: ['coche'] },
      { emoji: '⛽', nombre: 'nafta', claves: ['combustible', 'gnc'] },
      { emoji: '🅿️', nombre: 'estacionamiento', claves: ['cochera', 'garage'] },
      { emoji: '🛣️', nombre: 'peaje', claves: ['ruta'] },
      { emoji: '🔩', nombre: 'mecánico', claves: ['taller'] },
      { emoji: '🚲', nombre: 'bici', claves: ['bicicleta'] },
      { emoji: '✈️', nombre: 'vuelos', claves: ['avion', 'viaje'] },
      { emoji: '🏨', nombre: 'hotel', claves: ['alojamiento'] },
      { emoji: '🧳', nombre: 'vacaciones', claves: ['valija', 'turismo'] },
    ],
  },
  {
    grupo: 'Salud y cuidado',
    opciones: [
      { emoji: '💊', nombre: 'farmacia', claves: ['remedios', 'medicamentos'] },
      { emoji: '🏥', nombre: 'médico', claves: ['consulta', 'clinica', 'prepaga'] },
      { emoji: '🦷', nombre: 'dentista', claves: ['odontologo', 'muela'] },
      { emoji: '👓', nombre: 'óptica', claves: ['lentes', 'anteojos'] },
      { emoji: '🩺', nombre: 'estudios', claves: ['analisis', 'laboratorio'] },
      { emoji: '💇', nombre: 'peluquería', claves: ['corte', 'pelo'] },
      { emoji: '💅', nombre: 'manicura', claves: ['uñas'] },
      { emoji: '🧴', nombre: 'cuidado personal', claves: ['perfumeria', 'cosmetica'] },
      { emoji: '🏋️', nombre: 'gimnasio', claves: ['gym', 'pesas'] },
      { emoji: '⚽', nombre: 'deporte', claves: ['futbol', 'cancha'] },
      { emoji: '🧘', nombre: 'yoga', claves: ['pilates', 'meditacion'] },
    ],
  },
  {
    grupo: 'Mascotas',
    opciones: [
      { emoji: '🐾', nombre: 'mascotas', claves: ['huellas'] },
      { emoji: '🐶', nombre: 'perro', claves: ['can'] },
      { emoji: '🐱', nombre: 'gato', claves: ['michi'] },
      { emoji: '🦴', nombre: 'alimento mascota', claves: ['hueso', 'balanceado'] },
      { emoji: '🩹', nombre: 'veterinaria', claves: ['veterinario', 'vacuna'] },
      { emoji: '🐠', nombre: 'pecera', claves: ['peces'] },
    ],
  },
  {
    grupo: 'Ocio',
    opciones: [
      { emoji: '🎬', nombre: 'cine', claves: ['pelicula'] },
      { emoji: '🎟️', nombre: 'entradas', claves: ['recital', 'teatro', 'show'] },
      { emoji: '🎮', nombre: 'juegos', claves: ['videojuegos', 'play'] },
      { emoji: '🎵', nombre: 'música', claves: ['spotify', 'disco'] },
      { emoji: '📚', nombre: 'libros', claves: ['libreria', 'lectura'] },
      { emoji: '🎨', nombre: 'arte', claves: ['pintura', 'manualidades'] },
      { emoji: '🎉', nombre: 'salidas', claves: ['fiesta', 'joda'] },
      { emoji: '🎁', nombre: 'regalos', claves: ['regalo'] },
      { emoji: '📷', nombre: 'fotos', claves: ['camara'] },
    ],
  },
  {
    grupo: 'Otros',
    opciones: [
      { emoji: '👕', nombre: 'ropa', claves: ['remera', 'indumentaria'] },
      { emoji: '👟', nombre: 'calzado', claves: ['zapatillas', 'zapatos'] },
      { emoji: '👜', nombre: 'accesorios', claves: ['cartera', 'bolso'] },
      { emoji: '💻', nombre: 'tecnología', claves: ['compu', 'notebook', 'electronica'] },
      { emoji: '🎓', nombre: 'educación', claves: ['colegio', 'curso', 'facultad'] },
      { emoji: '👶', nombre: 'bebé', claves: ['pañales', 'chicos', 'hijos'] },
      { emoji: '💼', nombre: 'trabajo', claves: ['oficina'] },
      { emoji: '🛠️', nombre: 'servicio doméstico', claves: ['ayuda'] },
      { emoji: '💰', nombre: 'ahorro', claves: ['plata guardada'] },
      { emoji: '🏧', nombre: 'efectivo', claves: ['cajero', 'retiro'] },
      { emoji: '💸', nombre: 'otros', claves: ['varios'] },
      { emoji: '❤️', nombre: 'donación', claves: ['caridad'] },
    ],
  },
]

/** Todas las opciones en una sola lista, en el orden en que se muestran. */
export const TODOS_LOS_EMOJIS: OpcionEmoji[] = GRUPOS_EMOJI.flatMap((g) => g.opciones)

/**
 * Busca un icono por como se llama la cosa.
 *
 * Compara sin tildes ni mayusculas, y por PREFIJO de palabra: escribir "carn"
 * encuentra "carniceria", pero "ne" no trae "carne". Los que empiezan con lo
 * buscado van primero, que es lo que uno espera al teclear las primeras letras.
 */
export function buscarEmojis(texto: string): OpcionEmoji[] {
  const q = clave(texto)
  if (!q) return []

  const puntaje = (o: OpcionEmoji): number => {
    const nombres = [o.nombre, ...(o.claves ?? [])].map(clave)
    if (nombres.some((n) => n === q)) return 3
    if (nombres.some((n) => n.startsWith(q))) return 2
    // Tambien vale que empiece una palabra del medio: "personal" encuentra
    // "cuidado personal".
    if (nombres.some((n) => n.split(' ').some((p) => p.startsWith(q)))) return 1
    return 0
  }

  return TODOS_LOS_EMOJIS.map((o) => ({ o, p: puntaje(o) }))
    .filter((x) => x.p > 0)
    .sort((a, b) => b.p - a.p)
    .map((x) => x.o)
}

export type ErrorCategoria = 'sin-nombre' | 'muy-largo' | 'sin-emoji' | 'repetido'

export function validarCategoria(
  categories: Category[],
  borrador: { name: string; emoji: string },
  exceptoId?: UUID,
): { ok: true } | { ok: false; error: ErrorCategoria; existente?: Category } {
  const nombre = normalizarNombre(borrador.name)
  if (!nombre) return { ok: false, error: 'sin-nombre' }
  // El mismo límite que la base (length(trim(name)) between 1 and 40).
  if (nombre.length > 40) return { ok: false, error: 'muy-largo' }
  if (!primerSimbolo(borrador.emoji)) return { ok: false, error: 'sin-emoji' }
  const existente = nombreEnUso(categories, nombre, exceptoId)
  if (existente) return { ok: false, error: 'repetido', existente }
  return { ok: true }
}
