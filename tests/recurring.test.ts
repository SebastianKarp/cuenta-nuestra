import { describe, expect, it } from 'vitest'
import {
  advance,
  describeRecurrence,
  firstOccurrence,
  installmentProgress,
  lastDayOfMonth,
  lastInstallmentDate,
  occurrenceNumber,
  pendingRuns,
  recurringClientKey,
  withInstallmentLabel,
} from '../src/lib/recurring'

const monthly = (day: number | null, interval = 1) => ({
  frequency: 'monthly' as const,
  interval_count: interval,
  day_of_month: day,
  day_of_week: null,
})

describe('advance', () => {
  it('avanza un mes manteniendo el dia', () => {
    expect(advance('2026-09-05', monthly(5))).toBe('2026-10-05')
  })

  it('cruza el fin de año', () => {
    expect(advance('2026-12-10', monthly(10))).toBe('2027-01-10')
  })

  it('resuelve "el ultimo dia del mes"', () => {
    expect(advance('2026-01-31', monthly(-1))).toBe('2026-02-28')
    expect(advance('2028-01-31', monthly(-1))).toBe('2028-02-29')
  })

  it('soporta intervalos de varios meses', () => {
    expect(advance('2026-09-01', monthly(1, 3))).toBe('2026-12-01')
  })

  it('avanza semanalmente', () => {
    expect(
      advance('2026-09-03', { frequency: 'weekly', interval_count: 1, day_of_month: null, day_of_week: null }),
    ).toBe('2026-09-10')
  })

  it('ancla la semana al dia pedido', () => {
    // 2026-09-03 es jueves; pedimos lunes (1).
    const next = advance('2026-09-03', {
      frequency: 'weekly',
      interval_count: 1,
      day_of_month: null,
      day_of_week: 1,
    })
    expect(next).toBe('2026-09-14')
  })

  it('avanza un año y respeta el 29 de febrero', () => {
    const yearly = { frequency: 'yearly' as const, interval_count: 1, day_of_month: null, day_of_week: null }
    expect(advance('2028-02-29', yearly)).toBe('2029-02-28')
  })
})

describe('lastDayOfMonth', () => {
  it('conoce los meses cortos y los bisiestos', () => {
    expect(lastDayOfMonth(2026, 2)).toBe(28)
    expect(lastDayOfMonth(2028, 2)).toBe(29)
    expect(lastDayOfMonth(2026, 4)).toBe(30)
    expect(lastDayOfMonth(2026, 12)).toBe(31)
  })
})

describe('firstOccurrence', () => {
  it('usa el dia acordado si todavia no paso este mes', () => {
    expect(firstOccurrence('2026-09-01', monthly(10))).toBe('2026-09-10')
  })

  it('salta al mes siguiente si el dia ya paso', () => {
    expect(firstOccurrence('2026-09-15', monthly(10))).toBe('2026-10-10')
  })
})

describe('pendingRuns', () => {
  const base = { ...monthly(1), starts_on: '2020-01-01', ends_on: null, installments: null, is_active: true }

  it('no genera nada antes de tiempo', () => {
    expect(pendingRuns({ ...base, next_run_on: '2026-10-01' }, '2026-09-15')).toEqual([])
  })

  it('genera la cuota del dia', () => {
    expect(pendingRuns({ ...base, next_run_on: '2026-09-01' }, '2026-09-01')).toEqual(['2026-09-01'])
  })

  it('recupera los meses que la app estuvo cerrada, con su fecha real', () => {
    const runs = pendingRuns({ ...base, next_run_on: '2026-06-01' }, '2026-09-03')
    expect(runs).toEqual(['2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01'])
  })

  it('respeta la fecha de fin', () => {
    const runs = pendingRuns({ ...base, next_run_on: '2026-06-01', ends_on: '2026-07-15' }, '2026-09-03')
    expect(runs).toEqual(['2026-06-01', '2026-07-01'])
  })

  it('ignora las reglas pausadas', () => {
    expect(pendingRuns({ ...base, next_run_on: '2026-01-01', is_active: false }, '2026-09-03')).toEqual([])
  })

  it('no genera miles de gastos si la regla arranca en el pasado remoto', () => {
    const runs = pendingRuns({ ...base, next_run_on: '1990-01-01' }, '2026-09-03')
    expect(runs.length).toBeLessThanOrEqual(60)
  })
})

describe('compras en cuotas', () => {
  // Heladera en 6 cuotas, la primera el 10 de marzo.
  const heladera = {
    ...monthly(10),
    starts_on: '2026-03-10',
    ends_on: null,
    installments: 6,
    is_active: true,
  }

  it('numera las ocurrencias desde 1', () => {
    expect(occurrenceNumber('2026-03-10', monthly(10), '2026-03-10')).toBe(1)
    expect(occurrenceNumber('2026-03-10', monthly(10), '2026-05-10')).toBe(3)
    expect(occurrenceNumber('2026-03-10', monthly(10), '2026-08-10')).toBe(6)
  })

  it('devuelve null si la fecha no cae en la serie', () => {
    expect(occurrenceNumber('2026-03-10', monthly(10), '2026-05-11')).toBeNull()
    expect(occurrenceNumber('2026-03-10', monthly(10), '2026-02-10')).toBeNull()
  })

  it('sabe cuando cae la ultima cuota', () => {
    expect(lastInstallmentDate('2026-03-10', monthly(10), 6)).toBe('2026-08-10')
    expect(lastInstallmentDate('2026-03-10', monthly(10), 12)).toBe('2027-02-10')
    expect(lastInstallmentDate('2026-03-10', monthly(10), 1)).toBe('2026-03-10')
  })

  it('genera exactamente las cuotas pactadas y ni una mas', () => {
    // Arranca en marzo y miramos desde muy adelante: tienen que salir 6, no mas.
    const runs = pendingRuns({ ...heladera, next_run_on: '2026-03-10' }, '2027-12-31')
    expect(runs).toEqual([
      '2026-03-10',
      '2026-04-10',
      '2026-05-10',
      '2026-06-10',
      '2026-07-10',
      '2026-08-10',
    ])
  })

  it('pasada la ultima cuota no genera nada mas', () => {
    // next_run_on quedo en septiembre, que seria la cuota 7 de 6.
    expect(pendingRuns({ ...heladera, next_run_on: '2026-09-10' }, '2027-12-31')).toEqual([])
  })

  it('recupera las cuotas atrasadas sin pasarse del total', () => {
    const runs = pendingRuns({ ...heladera, next_run_on: '2026-06-10' }, '2027-01-01')
    expect(runs).toEqual(['2026-06-10', '2026-07-10', '2026-08-10'])
  })

  it('informa en que cuota va', () => {
    expect(installmentProgress({ ...heladera, next_run_on: '2026-03-10' })).toEqual({
      next: 1,
      total: 6,
      remaining: 6,
      finished: false,
    })
    expect(installmentProgress({ ...heladera, next_run_on: '2026-07-10' })).toEqual({
      next: 5,
      total: 6,
      remaining: 2,
      finished: false,
    })
  })

  it('se da por terminada despues de la ultima', () => {
    const progreso = installmentProgress({ ...heladera, next_run_on: '2026-09-10' })
    expect(progreso).toMatchObject({ remaining: 0, finished: true })
  })

  it('una regla indefinida no tiene progreso de cuotas', () => {
    expect(installmentProgress({ ...heladera, installments: null, next_run_on: '2026-03-10' })).toBeNull()
  })

  it('etiqueta cada gasto con su numero de cuota', () => {
    expect(withInstallmentLabel('Heladera', 3, 6)).toBe('Heladera (3/6)')
  })

  it('se describe como cuotas y no como "todos los meses"', () => {
    expect(describeRecurrence({ ...monthly(10), installments: 6 })).toBe('6 cuotas')
    expect(describeRecurrence({ ...monthly(10), installments: null })).toBe('Todos los meses el 10')
  })

  it('un año entero de cuotas cruza el fin de año sin perder la cuenta', () => {
    const anual = { ...monthly(28), starts_on: '2026-11-28', ends_on: null, installments: 12, is_active: true }
    const runs = pendingRuns({ ...anual, next_run_on: '2026-11-28' }, '2028-12-31')
    expect(runs).toHaveLength(12)
    expect(runs[11]).toBe('2027-10-28')
    expect(lastInstallmentDate('2026-11-28', anual, 12)).toBe('2027-10-28')
  })
})

describe('recurringClientKey', () => {
  it('es estable: dos celulares generan la misma clave', () => {
    expect(recurringClientKey('regla-1', '2026-09-01')).toBe(recurringClientKey('regla-1', '2026-09-01'))
  })

  it('cambia con la fecha y con la regla', () => {
    expect(recurringClientKey('regla-1', '2026-09-01')).not.toBe(recurringClientKey('regla-1', '2026-10-01'))
    expect(recurringClientKey('regla-1', '2026-09-01')).not.toBe(recurringClientKey('regla-2', '2026-09-01'))
  })

  it('produce un UUID valido para Postgres', () => {
    const key = recurringClientKey('regla-1', '2026-09-01')
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})
