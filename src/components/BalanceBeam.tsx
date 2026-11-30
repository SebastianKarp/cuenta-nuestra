import { useEffect, useState } from 'react'

interface BalanceBeamProps {
  /** Nombre y color de quien mira la pantalla (siempre a la izquierda). */
  meName: string
  meColor: string
  otherName: string
  otherColor: string
  /** Neto del usuario actual: positivo = le deben. */
  netCents: number
  /** Escala de referencia (el gasto del mes) para que la inclinación signifique algo. */
  referenceCents: number
}

/** Inclinación máxima. Más que esto se lee como un error de dibujo, no como una balanza. */
const MAX_ANGLE = 11

/**
 * La balanza.
 *
 * Es la única pieza con peso visual de la app y la que responde de un vistazo la
 * pregunta que la app existe para responder: ¿para qué lado está la cuenta?
 *
 * El lado que BAJA es el de quien puso más plata. Es la intuición física de
 * cualquier balanza: el platillo más cargado cae. Cuando están a mano el brazo
 * queda perfectamente horizontal, y esa quietud es la recompensa.
 *
 * La inclinación es proporcional a la deuda medida contra el gasto del mes, con
 * una raíz cuadrada para que una deuda chica igual se note. Es una señal
 * cualitativa a propósito: el número exacto está arriba, escrito. Por eso el
 * dibujo no lleva ninguna cifra encima — sería precisión inventada.
 */
export function BalanceBeam({
  meName,
  meColor,
  otherName,
  otherColor,
  netCents,
  referenceCents,
}: BalanceBeamProps) {
  const referencia = Math.max(referenceCents, Math.abs(netCents), 1)
  const proporcion = Math.min(1, Math.abs(netCents) / referencia)
  const magnitud = MAX_ANGLE * Math.sqrt(proporcion)
  // Positivo = me deben = yo puse más = mi lado (izquierda) baja = antihorario.
  const objetivo = netCents === 0 ? 0 : netCents > 0 ? -magnitud : magnitud

  // Arranca nivelada y cae a su posición: un solo momento de movimiento en toda
  // la app, y ocurre justo donde está la información.
  const [angulo, setAngulo] = useState(0)
  useEffect(() => {
    const t = window.setTimeout(() => setAngulo(objetivo), 60)
    return () => window.clearTimeout(t)
  }, [objetivo])

  const nivelada = netCents === 0

  return (
    <svg
      className="beam"
      viewBox="0 0 320 112"
      role="img"
      aria-label={
        nivelada
          ? 'La cuenta está equilibrada.'
          : `La cuenta se inclina hacia ${netCents > 0 ? meName : otherName}, que puso más.`
      }
    >
      {/* Base y fulcro: lo único fijo del dibujo. */}
      <line x1="130" y1="87" x2="190" y2="87" stroke="var(--linea-fuerte)" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M160 53 L171 85 L149 85 Z" fill="var(--tinta)" />

      <g
        className="beam-arm"
        style={{ transform: `rotate(${angulo}deg)`, transformOrigin: '160px 46px' }}
      >
        <line
          x1="34"
          y1="46"
          x2="286"
          y2="46"
          stroke="var(--tinta)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle cx="34" cy="46" r="9.5" fill={meColor} />
        <circle cx="286" cy="46" r="9.5" fill={otherColor} />
      </g>

      {/* Los nombres no se inclinan: son etiquetas del mundo, no del mecanismo. */}
      <text className="beam-name" x="34" y="108" textAnchor="middle">
        {meName}
      </text>
      <text className="beam-name" x="286" y="108" textAnchor="middle">
        {otherName}
      </text>
    </svg>
  )
}
