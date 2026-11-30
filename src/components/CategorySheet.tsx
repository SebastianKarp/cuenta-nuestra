import type { CategorySelection } from './charts'
import { ExpenseList } from './ExpenseList'
import { Sheet } from './Sheet'
import { formatMoney } from '../lib/money'
import type { Scope } from '../lib/stats'
import type { Expense } from '../lib/types'

interface CategorySheetProps {
  seleccion: CategorySelection
  /** Los gastos REALES de esas categorías, en el alcance y el período elegidos. */
  gastos: Expense[]
  /** El número que mostraba la barra, para que el desglose coincida con lo que se tocó. */
  totalCents: number
  scope: Scope
  currency: string
  periodLabel: string
  onSelect: (gasto: Expense) => void
  onClose: () => void
}

/**
 * Lo que hay adentro de una barra de "En qué se va la plata".
 *
 * La lista muestra los gastos REALES, con su monto completo, igual que la
 * pantalla de Gastos: cada fila es un movimiento que pasó. Y cada fila abre ese
 * gasto para editarlo.
 *
 * En "Todo lo mío" las barras están hechas con toMyShare —tu parte, no el
 * precio— y esos gastos proyectados NO pueden llegar acá: abrir uno para
 * editarlo y guardarlo reescribiría el gasto de los dos con la mitad del monto.
 * Por eso el total de arriba sale de la proyección (para coincidir con la barra
 * que se tocó) y la lista sale de los gastos de verdad.
 */
export function CategorySheet({
  seleccion,
  gastos,
  totalCents,
  scope,
  currency,
  periodLabel,
  onSelect,
  onClose,
}: CategorySheetProps) {
  const esSinCategoria = seleccion.ids.includes(null)
  const cantidad = gastos.length

  return (
    <Sheet title={`${seleccion.emoji} ${seleccion.name}`} onClose={onClose}>
      <div className="stack" style={{ gap: 14 }}>
        <div>
          <div className="money" style={{ fontSize: 30, fontWeight: 700, letterSpacing: '-0.04em' }}>
            {formatMoney(totalCents, { currency, compact: true })}
          </div>
          <p className="hint" style={{ margin: '2px 0 0' }}>
            {cantidad} {cantidad === 1 ? 'gasto' : 'gastos'} · {periodLabel.toLocaleLowerCase('es-AR')}
          </p>

          {scope === 'mine' && cantidad > 0 && (
            <p className="hint" style={{ margin: '8px 0 0' }}>
              Ese total es tu parte. Abajo va cada gasto con su monto completo, y lo que te tocó al costado.
            </p>
          )}

          {/*
            "Sin categoría" es la barra que más conviene abrir: todo lo que hay
            adentro es plata que el gráfico no puede explicar. Arreglarlo desde
            acá es un toque por gasto, y al guardarlo desaparece de la lista.
          */}
          {esSinCategoria && cantidad > 0 && (
            <p className="hint" style={{ margin: '8px 0 0' }}>
              Tocá cada uno para ponerle categoría. Al guardarlo sale de esta lista.
            </p>
          )}
        </div>

        <div className="ledger">
          <ExpenseList
            expenses={gastos}
            onSelect={onSelect}
            emptyMessage={esSinCategoria ? 'No queda ningún gasto sin categoría.' : 'No hay gastos acá en este período.'}
          />
        </div>
      </div>
    </Sheet>
  )
}
