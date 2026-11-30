import { useId, useState } from 'react'
import { formatMoney } from '../lib/money'
import { formatPercent } from '../lib/format'
import type { MonthBucket, CategorySlice } from '../lib/stats'
import type { UUID } from '../lib/types'

/**
 * Los graficos se dibujan a mano en SVG en vez de traer una libreria de charts.
 * Son dos formas fijas y muy simples; una libreria pesaria mas que toda la app y
 * habria que pelearle igual el color, el modo oscuro y el tooltip.
 *
 * La paleta sale de tokens (--series-1 / --series-2) validados para daltonismo y
 * contraste en claro y oscuro. Nunca mas de dos series: si algun dia son tres
 * personas, esto pasa a barras apiladas con la misma escala.
 */

/** Camino de una barra vertical con las puntas de arriba redondeadas. */
function barPath(x: number, y: number, w: number, h: number, r = 4): string {
  const radius = Math.min(r, w / 2, Math.max(h, 0))
  if (h <= 0.5) return ''
  return [
    `M ${x} ${y + h}`,
    `L ${x} ${y + radius}`,
    `Q ${x} ${y} ${x + radius} ${y}`,
    `L ${x + w - radius} ${y}`,
    `Q ${x + w} ${y} ${x + w} ${y + radius}`,
    `L ${x + w} ${y + h}`,
    'Z',
  ].join(' ')
}

function niceCeil(value: number): number {
  if (value <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(value))
  return Math.ceil(value / magnitude) * magnitude
}

// ============================================================ meses x persona

interface MonthlyBarsProps {
  months: MonthBucket[]
  people: { id: UUID; name: string }[]
  currency: string
  /** El color de cada persona, el mismo que usa la balanza y la lista. */
  colorFor: (id: UUID) => string
}

export function MonthlyBars({ months, people, currency, colorFor }: MonthlyBarsProps) {
  const [hover, setHover] = useState<number | null>(null)
  const titleId = useId()

  const W = 340
  const H = 196
  const PAD = { top: 26, right: 6, bottom: 24, left: 6 }
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom

  const series = people.slice(0, 2)
  const maxValue = Math.max(
    1,
    ...months.map((m) => Math.max(...series.map((p) => m.perMember[p.id] ?? 0))),
  )
  const scaleMax = niceCeil(maxValue)

  const groupW = plotW / Math.max(months.length, 1)
  const GAP = 2 // separacion de superficie entre barras vecinas
  const barW = Math.max(6, (groupW * 0.62 - GAP * (series.length - 1)) / series.length)
  const groupInner = barW * series.length + GAP * (series.length - 1)

  const y = (value: number) => PAD.top + plotH - (value / scaleMax) * plotH

  const active = hover !== null ? months[hover] : undefined
  const hasData = months.some((m) => m.totalCents > 0)

  return (
    <div className="chart-frame">
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-labelledby={titleId}
        onPointerLeave={() => setHover(null)}
      >
        <title id={titleId}>Gasto de cada uno por mes</title>

        {/* Grilla recesiva: tres lineas alcanzan para leer magnitud. */}
        {[0, 0.5, 1].map((t) => (
          <line
            key={t}
            x1={PAD.left}
            x2={W - PAD.right}
            y1={PAD.top + plotH * (1 - t)}
            y2={PAD.top + plotH * (1 - t)}
            stroke={t === 0 ? 'var(--linea-fuerte)' : 'var(--linea)'}
            strokeWidth={1}
          />
        ))}

        <text x={PAD.left} y={PAD.top - 9} fontSize={10.5} fill="var(--tinta-3)">
          {formatMoney(scaleMax, { currency, compact: true })}
        </text>

        {months.map((month, i) => {
          const gx = PAD.left + groupW * i + (groupW - groupInner) / 2
          return (
            <g key={month.key}>
              {/* Zona de contacto de todo el mes: mas grande que las barras. */}
              <rect
                x={PAD.left + groupW * i}
                y={PAD.top}
                width={groupW}
                height={plotH}
                fill={hover === i ? 'var(--hueco)' : 'transparent'}
                opacity={hover === i ? 0.7 : 1}
                onPointerEnter={() => setHover(i)}
                onPointerDown={() => setHover(i)}
              />
              {series.map((person, s) => {
                const value = month.perMember[person.id] ?? 0
                const top = y(value)
                return (
                  <path
                    key={person.id}
                    d={barPath(gx + s * (barW + GAP), top, barW, PAD.top + plotH - top)}
                    fill={colorFor(person.id)}
                    pointerEvents="none"
                  />
                )
              })}
              <text
                x={PAD.left + groupW * i + groupW / 2}
                y={H - 8}
                fontSize={10.5}
                textAnchor="middle"
                fill={hover === i ? 'var(--tinta)' : 'var(--tinta-3)'}
                pointerEvents="none"
              >
                {month.label}
              </text>
            </g>
          )
        })}
      </svg>

      {active && (
        <div
          className="tooltip"
          style={{
            left: `${((PAD.left + groupW * hover! + groupW / 2) / W) * 100}%`,
            top: `${(PAD.top / H) * 100}%`,
          }}
        >
          <div className="t-title">{active.label}</div>
          {series.map((p) => (
            <div className="t-row" key={p.id}>
              <span className="legend-swatch" style={{ background: colorFor(p.id) }} />
              {p.name}: {formatMoney(active.perMember[p.id] ?? 0, { currency, compact: true })}
            </div>
          ))}
        </div>
      )}

      <div className="legend">
        {series.map((p) => (
          <span className="legend-item" key={p.id}>
            <span className="legend-swatch" style={{ background: colorFor(p.id) }} />
            {p.name}
          </span>
        ))}
      </div>

      {!hasData && <p className="hint">Todavía no hay gastos en estos meses.</p>}

      <details className="table-toggle">
        <summary>Ver los números</summary>
        <table className="data-table">
          <thead>
            <tr>
              <th>Mes</th>
              {series.map((p) => (
                <th key={p.id}>{p.name}</th>
              ))}
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.key}>
                <td>{m.label}</td>
                {series.map((p) => (
                  <td key={p.id}>{formatMoney(m.perMember[p.id] ?? 0, { currency, compact: true })}</td>
                ))}
                <td>{formatMoney(m.totalCents, { currency, compact: true })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

// =============================================================== categorias

/**
 * Lo que representa una fila del ranking, para abrir su desglose.
 *
 * Es una LISTA de categorias y no un id suelto por la fila "Otras N", que junta
 * las que no entran. Con un id suelto, esa fila y "Sin categoria" compartirian
 * el mismo null, y tocar "Otras 3" mostraria los gastos sin categoria.
 */
export interface CategorySelection {
  ids: (UUID | null)[]
  name: string
  emoji: string
}

interface CategoryBarsProps {
  slices: CategorySlice[]
  currency: string
  limit?: number
  /** Si viene, cada fila se puede tocar para ver sus gastos. */
  onSelect?: (seleccion: CategorySelection) => void
}

/**
 * Ranking por categoria: barras horizontales, un solo color.
 *
 * Un color por categoria seria pintar diez hues que nadie puede distinguir ni
 * recordar; ademas el nombre esta pegado a la barra, asi que el color no aporta
 * identidad. La comparacion aca es de magnitud, y para magnitud lo que importa es
 * el largo.
 */
export function CategoryBars({ slices, currency, limit = 8, onSelect }: CategoryBarsProps) {
  const shown = slices.slice(0, limit)
  const rest = slices.slice(limit)
  const restTotal = rest.reduce((acc, s) => acc + s.totalCents, 0)
  const rows: (CategorySlice & { ids: (UUID | null)[] })[] = [
    ...shown.map((s) => ({ ...s, ids: [s.categoryId] })),
    ...(restTotal > 0
      ? [
          {
            categoryId: null,
            ids: rest.map((s) => s.categoryId),
            name: `Otras ${rest.length}`,
            emoji: '➕',
            totalCents: restTotal,
            count: rest.reduce((a, s) => a + s.count, 0),
            share: rest.reduce((a, s) => a + s.share, 0),
          },
        ]
      : []),
  ]

  const max = Math.max(1, ...rows.map((r) => r.totalCents))

  if (rows.length === 0) {
    return <p className="hint">Sin gastos en este período.</p>
  }

  return (
    <div>
      {rows.map((row) => {
        const contenido = (
          <>
            <div className="bar-label">
              <span aria-hidden="true">{row.emoji}</span>
              <span className="name">{row.name}</span>
              <span className="muted" style={{ fontSize: 12 }}>
                {formatPercent(row.share)}
              </span>
            </div>
            <div className="bar-value">
              {formatMoney(row.totalCents, { currency, compact: true })}
              {onSelect && (
                <span className="bar-chevron" aria-hidden="true">
                  ›
                </span>
              )}
            </div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{ width: `${Math.max(2, (row.totalCents / max) * 100)}%` }}
                role="img"
                aria-label={`${row.name}: ${formatMoney(row.totalCents, { currency })}`}
              />
            </div>
          </>
        )

        const clave = row.ids.join(',') || row.name

        return onSelect ? (
          <button
            type="button"
            className="bar-row bar-row-btn"
            key={clave}
            aria-label={`Ver los gastos de ${row.name}`}
            onClick={() => onSelect({ ids: row.ids, name: row.name, emoji: row.emoji })}
          >
            {contenido}
          </button>
        ) : (
          <div className="bar-row" key={clave}>
            {contenido}
          </div>
        )
      })}
    </div>
  )
}

// ============================================================== comparacion

interface SplitMeterProps {
  people: { id: UUID; name: string }[]
  values: Map<UUID, number>
  currency: string
  colorFor: (id: UUID) => string
}

/** Una sola barra apilada: cuanto del total gastado le corresponde a cada uno. */
export function SplitMeter({ people, values, currency, colorFor }: SplitMeterProps) {
  const series = people.slice(0, 2)
  const total = series.reduce((acc, p) => acc + (values.get(p.id) ?? 0), 0)
  if (total <= 0) return <p className="hint">Sin gastos en este período.</p>

  return (
    <div>
      <div style={{ display: 'flex', gap: 2, height: 10, borderRadius: 4, overflow: 'hidden' }}>
        {series.map((p) => (
          <div
            key={p.id}
            style={{
              width: `${((values.get(p.id) ?? 0) / total) * 100}%`,
              background: colorFor(p.id),
            }}
          />
        ))}
      </div>
      <div className="legend">
        {series.map((p) => (
          <span className="legend-item" key={p.id}>
            <span className="legend-swatch" style={{ background: colorFor(p.id) }} />
            {p.name} · <strong className="tnum">{formatMoney(values.get(p.id) ?? 0, { currency, compact: true })}</strong>{' '}
            <span className="muted">{formatPercent((values.get(p.id) ?? 0) / total)}</span>
          </span>
        ))}
      </div>
    </div>
  )
}
