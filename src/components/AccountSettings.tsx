import { useState } from 'react'
import { incomesIn, salaryFor, salaryHistory } from '../lib/cash'
import { formatLongDate, formatMonthTitle } from '../lib/format'
import { currencySymbol, formatMoney, parseAmountToCents } from '../lib/money'
import { todayISO } from '../lib/recurring'
import { currentMonthKey, monthLabel } from '../lib/stats'
import { useApp } from '../store/AppContext'

/**
 * Tu sueldo y tus ingresos, en Ajustes.
 *
 * Cambiar el sueldo NO pisa el anterior: guarda uno nuevo desde el mes que
 * elijas, y los meses viejos siguen calculándose con el que estaba. Por eso el
 * formulario pregunta "desde cuándo" y hay un historial abajo: son las dos
 * caras de la misma decisión, y esconder el historial haría parecer que el
 * valor se sobrescribe.
 */
/** "desde Agosto" quedaria con mayuscula a mitad de frase. */
function mesEnMinuscula(fecha: string): string {
  return formatMonthTitle(fecha.slice(0, 7)).toLocaleLowerCase('es-AR')
}

/** En el historial el mes va corto: la columna es angosta y son varias filas. */
function mesCorto(fecha: string): string {
  return `${monthLabel(fecha.slice(0, 7))} ${fecha.slice(0, 4)}`
}

export function AccountSettings() {
  const { group, session, salaries, incomes, saveSalary, deleteSalary, addIncome, deleteIncome } = useApp()

  const currency = group?.currency ?? 'ARS'
  const meId = session?.user.id ?? ''
  const mes = currentMonthKey()

  const vigente = salaryFor(salaries, mes, meId)
  const historial = salaryHistory(salaries, meId)
  const delMes = incomesIn(incomes, mes, meId)

  const [editandoSueldo, setEditandoSueldo] = useState(false)
  const [montoSueldo, setMontoSueldo] = useState('')
  const [desde, setDesde] = useState(mes)
  const [guardando, setGuardando] = useState(false)
  const [errorSueldo, setErrorSueldo] = useState<string | null>(null)

  const [anotandoIngreso, setAnotandoIngreso] = useState(false)
  const [descIngreso, setDescIngreso] = useState('')
  const [montoIngreso, setMontoIngreso] = useState('')
  const [fechaIngreso, setFechaIngreso] = useState(todayISO())
  const [errorIngreso, setErrorIngreso] = useState<string | null>(null)

  function abrirSueldo() {
    setMontoSueldo(vigente === null ? '' : formatMoney(vigente, { currency, withSymbol: false, compact: true }))
    setDesde(mes)
    setErrorSueldo(null)
    setEditandoSueldo(true)
  }

  async function guardarSueldo() {
    const cents = parseAmountToCents(montoSueldo, currency)
    if (cents === null || cents < 0) return setErrorSueldo('Poné un monto.')
    setGuardando(true)
    try {
      await saveSalary({ amountCents: cents, startsOn: `${desde}-01` })
      setEditandoSueldo(false)
    } catch (e) {
      setErrorSueldo(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally {
      setGuardando(false)
    }
  }

  async function guardarIngreso() {
    const cents = parseAmountToCents(montoIngreso, currency)
    if (cents === null || cents <= 0) return setErrorIngreso('Poné un monto.')
    const descripcion = descIngreso.trim() || 'Ingreso'
    setGuardando(true)
    try {
      await addIncome({ description: descripcion, amountCents: cents, receivedOn: fechaIngreso })
      setAnotandoIngreso(false)
      setDescIngreso('')
      setMontoIngreso('')
    } catch (e) {
      setErrorIngreso(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <>
      <section className="card">
        <div className="row-between" style={{ marginBottom: 4 }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            Tu sueldo
          </h2>
          {!editandoSueldo && (
            <button className="btn btn-ghost btn-sm" onClick={abrirSueldo}>
              {vigente === null ? '+ Cargar' : 'Cambiar'}
            </button>
          )}
        </div>

        <p className="hint" style={{ margin: '0 0 12px' }}>
          Solo lo ves vos. Sirve para saber cuánto te queda del mes en Estadísticas → Todo lo mío.
        </p>

        {vigente !== null && !editandoSueldo && (
          <>
            <div className="money" style={{ fontSize: 26, fontWeight: 700 }}>
              {formatMoney(vigente, { currency, compact: true })}
            </div>
            {historial[0] && (
              <p className="hint" style={{ margin: '2px 0 0' }}>
                vigente desde {mesEnMinuscula(historial[0].starts_on)}
              </p>
            )}
            {/* Con un solo sueldo no hay historial que mostrar, pero tiene que
                poder quitarse: si no, la unica forma de dejar de usar esto
                seria poner cero, que significa otra cosa. */}
            {historial.length === 1 && historial[0] && (
              <button
                className="btn btn-quiet btn-sm"
                style={{ marginTop: 10 }}
                onClick={() => void deleteSalary(historial[0]!.id)}
              >
                Quitar el sueldo
              </button>
            )}
          </>
        )}

        {editandoSueldo && (
          <div className="stack" style={{ gap: 12 }}>
            <div className="amount-input">
              <span className="cur">{currencySymbol(currency)}</span>
              <input
                data-autofocus
                inputMode="decimal"
                placeholder="0"
                aria-label="Sueldo"
                size={Math.max(1, montoSueldo.length)}
                value={montoSueldo}
                onChange={(e) => setMontoSueldo(e.target.value)}
                onFocus={(e) => e.target.select()}
              />
            </div>

            <div className="field">
              <label className="label" htmlFor="sueldo-desde">
                Desde
              </label>
              <input
                id="sueldo-desde"
                className="input"
                type="month"
                value={desde}
                max={mes}
                onChange={(e) => setDesde(e.target.value || mes)}
              />
              <span className="hint">
                Los meses anteriores siguen con el sueldo que tenían. Si te aumentaron, dejá este mes; si te
                equivocaste al cargarlo, elegí el mes del error.
              </span>
            </div>

            {errorSueldo && <p className="error-text">{errorSueldo}</p>}

            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-primary btn-sm" onClick={() => void guardarSueldo()} disabled={guardando}>
                {guardando ? 'Guardando...' : 'Guardar'}
              </button>
              <button className="btn btn-quiet btn-sm" onClick={() => setEditandoSueldo(false)} disabled={guardando}>
                Cancelar
              </button>
            </div>
          </div>
        )}

        {historial.length > 1 && !editandoSueldo && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--linea)' }}>
            <div className="eyebrow" style={{ marginBottom: 6 }}>
              Historial
            </div>
            <table className="data-table">
              <tbody>
                {historial.map((s) => (
                  <tr key={s.id}>
                    <td>desde {mesCorto(s.starts_on)}</td>
                    <td>
                      {formatMoney(s.amount_cents, { currency, compact: true })}
                      {historial.length > 1 && (
                        <button
                          className="btn btn-quiet btn-sm"
                          style={{ marginLeft: 8 }}
                          aria-label={`Borrar el sueldo desde ${s.starts_on}`}
                          onClick={() => void deleteSalary(s.id)}
                        >
                          ×
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="row-between" style={{ marginBottom: 4 }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            Ingresos de {formatMonthTitle(mes)}
          </h2>
          {!anotandoIngreso && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setErrorIngreso(null)
                setFechaIngreso(todayISO())
                setAnotandoIngreso(true)
              }}
            >
              + Anotar
            </button>
          )}
        </div>

        <p className="hint" style={{ margin: '0 0 12px' }}>
          Todo lo que entró y no es el sueldo: un freelance, el aguinaldo, una devolución.
        </p>

        {anotandoIngreso && (
          <div className="stack" style={{ gap: 12, marginBottom: 14 }}>
            <div className="amount-input">
              <span className="cur">{currencySymbol(currency)}</span>
              <input
                data-autofocus
                inputMode="decimal"
                placeholder="0"
                aria-label="Monto del ingreso"
                size={Math.max(1, montoIngreso.length)}
                value={montoIngreso}
                onChange={(e) => setMontoIngreso(e.target.value)}
                onFocus={(e) => e.target.select()}
              />
            </div>
            <input
              className="input"
              placeholder="¿De qué fue? Ej: freelance"
              aria-label="Descripción del ingreso"
              maxLength={120}
              value={descIngreso}
              onChange={(e) => setDescIngreso(e.target.value)}
            />
            <input
              className="input"
              type="date"
              aria-label="Cuándo entró"
              value={fechaIngreso}
              max={todayISO()}
              onChange={(e) => setFechaIngreso(e.target.value)}
            />

            {errorIngreso && <p className="error-text">{errorIngreso}</p>}

            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-primary btn-sm" onClick={() => void guardarIngreso()} disabled={guardando}>
                {guardando ? 'Guardando...' : 'Guardar'}
              </button>
              <button className="btn btn-quiet btn-sm" onClick={() => setAnotandoIngreso(false)} disabled={guardando}>
                Cancelar
              </button>
            </div>
          </div>
        )}

        {delMes.length === 0 ? (
          <p className="hint" style={{ margin: 0 }}>
            Este mes no anotaste ninguno.
          </p>
        ) : (
          <table className="data-table">
            <tbody>
              {delMes.map((i) => (
                <tr key={i.id}>
                  <td>
                    {i.description}
                    <br />
                    <span className="hint">{formatLongDate(i.received_on)}</span>
                  </td>
                  <td>
                    {formatMoney(i.amount_cents, { currency, compact: true })}
                    <button
                      className="btn btn-quiet btn-sm"
                      style={{ marginLeft: 8 }}
                      aria-label={`Borrar ${i.description}`}
                      onClick={() => void deleteIncome(i.id)}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
