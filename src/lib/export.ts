import { centsToUnits } from './money'
import type { Category, Expense, UUID } from './types'

/**
 * Exportar a CSV no es una funcion decorativa: es lo que hace que los datos sigan
 * siendo de la pareja y no de la app. Sale todo, con una fila por participante y
 * por gasto, para que se pueda auditar cualquier balance en una planilla.
 *
 * "Todo" es todo lo que quien exporta puede ver, que incluye sus gastos
 * personales y no los del otro: los del otro nunca llegaron a este dispositivo.
 */
function escapeCell(value: string | number): string {
  const text = String(value)
  return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function buildCsv(
  expenses: Expense[],
  categories: Category[],
  nameOf: (id: UUID) => string,
): string {
  const categoryName = new Map(categories.map((c) => [c.id, c.name]))

  const header = [
    'fecha',
    'descripción',
    'categoría',
    'monto_total',
    'moneda',
    'tipo_cambio',
    'pago',
    'participante',
    'parte',
    'sección',
    'tipo',
    'origen',
    'nota',
  ]

  const rows = expenses
    .filter((e) => !e.deleted_at)
    .flatMap((e) =>
      e.shares.map((s) =>
        [
          e.spent_at,
          e.description,
          e.category_id ? (categoryName.get(e.category_id) ?? '') : '',
          centsToUnits(e.amount_cents, e.currency),
          e.currency,
          e.fx_rate,
          nameOf(e.paid_by),
          nameOf(s.user_id),
          centsToUnits(s.share_cents, e.currency),
          e.bucket_id ?? '',
          e.kind === 'loan' ? 'préstamo' : e.kind === 'personal' ? 'personal' : 'gasto',
          e.source,
          e.notes ?? '',
        ].map(escapeCell).join(','),
      ),
    )

  // BOM para que Excel en Windows no rompa las tildes.
  return `﻿${[header.join(','), ...rows].join('\r\n')}\r\n`
}

export function exportCsv(
  expenses: Expense[],
  categories: Category[],
  nameOf: (id: UUID) => string,
  groupName: string,
): void {
  const csv = buildCsv(expenses, categories, nameOf)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${groupName.toLowerCase().replace(/\s+/g, '-')}-gastos.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Sin esto el blob queda en memoria hasta que se cierre la pestaña.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
