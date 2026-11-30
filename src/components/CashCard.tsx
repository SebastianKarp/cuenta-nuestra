import { Link } from 'react-router-dom'
import type { CashFlow } from '../lib/cash'
import { formatMoney } from '../lib/money'

interface CashCardProps {
  cash: CashFlow
  /** Lo que te costó en el período: tu parte de lo compartido más tus personales. */
  costCents: number
  /** Cómo se llama ese costo en esta pantalla. */
  costLabel: string
  /** Promedio diario de lo que te costó, o null fuera del mes en curso. */
  dailyCents: number | null
  /**
   * En "Personal" la tarjeta se reduce a una sola pregunta —cuánta plata tenés—
   * porque el resto de esa pantalla habla de otra cosa. El desglose completo
   * vive en "Todo lo mío", en un solo lugar, para que dos versiones del mismo
   * número no puedan discrepar.
   */
  compact?: boolean
  currency: string
  periodLabel: string
}

/**
 * Tu cuenta, en un solo lugar.
 *
 * Los dos números que la gente confunde y que acá van uno debajo del otro:
 *
 *   SALIÓ    todo lo que pusiste vos, entero. Un súper a medias sale $50.000.
 *   TE COSTÓ tu parte. Ese mismo súper te costó $25.000.
 *
 * La diferencia entre los dos es plata que te vuelve, así que no se calcula
 * aparte: se resta. Un número menos que pueda contradecir a los otros.
 *
 * "Te queda" es de ESTE MES y no arrastra saldo. Nunca dice ser tu saldo
 * bancario: la app no ve tu cuenta, y un número que se hace pasar por eso sería
 * peor que no tenerlo.
 */
export function CashCard({
  cash,
  costCents,
  costLabel,
  dailyCents,
  compact = false,
  currency,
  periodLabel,
}: CashCardProps) {
  const money = (c: number) => formatMoney(c, { currency, compact: true })

  // Lo que te vuelve es exactamente lo que pusiste de más: no hace falta
  // preguntarle al balance, que además es un total y no de este mes.
  const aFavor = cash.spentCents - costCents

  // Hay con qué armar el mes: entró algo, sea sueldo o un ingreso suelto.
  const hayIngresos = cash.leftCents !== null

  return (
    <section className="card">
      <div className="eyebrow">
        {compact ? 'Disponible' : 'Tu cuenta'} · {periodLabel}
      </div>

      <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-0.03em' }} className="tnum">
        {money(hayIngresos ? cash.leftCents! : cash.outCents)}
      </div>
      <p className="hint" style={{ margin: '2px 0 0' }}>
        {hayIngresos ? 'te queda de lo que entró este mes' : 'salió de tu cuenta'}
      </p>

      <table className="data-table" style={{ marginTop: 14 }}>
        <tbody>
          {hayIngresos && !compact && (
            <tr>
              <td>
                Entró
                {cash.salaryCents === null && (
                  <>
                    <br />
                    <span className="hint">solo lo que anotaste; no hay sueldo cargado</span>
                  </>
                )}
              </td>
              <td>{money(cash.inCents)}</td>
            </tr>
          )}

          {/* Sin ingresos, esta fila ya es la cifra grande de arriba. */}
          {hayIngresos && !compact && (
            <tr>
              <td>Salió de tu cuenta</td>
              <td>{money(cash.outCents)}</td>
            </tr>
          )}

          <tr>
            <td>
              {costLabel}
              {/* Corto a propósito: la fila de abajo ya explica el resto. */}
              <br />
              <span className="hint">
                {compact ? 'ya descontado' : 'tu parte'}
                {dailyCents !== null && ` · ${money(dailyCents)} por día`}
              </span>
            </td>
            <td>{money(costCents)}</td>
          </tr>

          {!compact && aFavor !== 0 && (
            <tr>
              <td>{aFavor > 0 ? 'Te vuelve cuando salden' : 'Le debés de este mes'}</td>
              <td>{money(Math.abs(aFavor))}</td>
            </tr>
          )}
        </tbody>
      </table>

      {/* La aclaracion importa: es plata del mes entero, no de esta pantalla. */}
      {compact && (
        <p className="hint" style={{ margin: '10px 0 0' }}>
          Es toda tu plata del mes, no solo la de acá. El detalle, en <strong>Todo lo mío</strong>.
        </p>
      )}

      {!hayIngresos && (
        <p className="hint" style={{ margin: '10px 0 0' }}>
          Cargá tu sueldo o un ingreso en <Link to="/ajustes">Ajustes</Link> y esto también te va a decir cuánto te
          queda del mes.
        </p>
      )}
    </section>
  )
}
