import { useEffect, useState } from 'react'
import { firstName } from '../lib/format'
import {
  apagarAvisos,
  encenderAvisos,
  estadoAvisos,
  guardarRecordatorio,
  leerRecordatorio,
  probarAviso,
  type EstadoAvisos,
  type Recordatorio,
} from '../lib/push'
import { useApp } from '../store/AppContext'

/**
 * El interruptor de los avisos.
 *
 * Es por teléfono, no por persona: si usás la app en el celular y en la compu,
 * cada uno se prende por separado. Por eso la pantalla dice "en este teléfono"
 * y no "para mí".
 *
 * Los estados no son dos sino cinco, y cada uno necesita decir algo distinto:
 * "no se pudo" por un iPhone sin instalar y "no se pudo" porque dijiste que no
 * se arreglan en lugares completamente diferentes.
 */
/** De 6 a 23: nadie quiere que le recuerden anotar gastos a las cuatro de la mañana. */
const HORAS = Array.from({ length: 18 }, (_, i) => i + 6)

export function NotificationSettings() {
  const { session, members, memberName } = useApp()
  const [estado, setEstado] = useState<EstadoAvisos | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [prueba, setPrueba] = useState<string | null>(null)
  const [recordatorio, setRecordatorio] = useState<Recordatorio | null>(null)

  const meId = session?.user.id ?? ''
  const otro = members.find((m) => m.user_id !== meId)
  const nombreOtro = otro ? firstName(memberName(otro.user_id)) : 'la otra persona'

  useEffect(() => {
    void estadoAvisos().then(setEstado)
  }, [])

  useEffect(() => {
    if (meId) void leerRecordatorio(meId).then(setRecordatorio)
  }, [meId])

  /** Guarda enseguida: un interruptor con botón "Guardar" al lado no es un interruptor. */
  async function cambiarRecordatorio(cambio: Partial<Recordatorio>) {
    if (!recordatorio) return
    const siguiente = { ...recordatorio, ...cambio }
    setRecordatorio(siguiente)
    try {
      await guardarRecordatorio(meId, siguiente)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el recordatorio.')
      setRecordatorio(recordatorio)
    }
  }

  /**
   * El botón que convierte "no me llegó nada" en un dato.
   *
   * El servidor devuelve a cuántos aparatos salió el aviso, y ese número separa
   * dos problemas muy distintos: cero es que este teléfono no quedó suscrito;
   * uno o más es que salió bien y no llegó, que ya es cosa del teléfono.
   */
  async function probar() {
    setError(null)
    setPrueba(null)
    setTrabajando(true)
    try {
      const enviados = await probarAviso()
      setPrueba(
        enviados === 0
          ? 'El servidor no encontró este teléfono suscrito. Apagá los avisos y volvé a activarlos.'
          : `Salió a ${enviados} aparato(s). Si no ves la notificación en unos segundos, el problema está en el teléfono: fijate que la app tenga permiso en los ajustes de Android y que no esté en ahorro de batería.`,
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo probar.')
    } finally {
      setTrabajando(false)
    }
  }

  async function alternar() {
    setError(null)
    setTrabajando(true)
    try {
      setEstado(estado === 'encendido' ? await apagarAvisos() : await encenderAvisos(meId))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar.')
    } finally {
      setTrabajando(false)
    }
  }

  if (estado === null) return null

  return (
    <section className="card">
      <h2 className="section-title" style={{ margin: '0 0 4px' }}>
        Avisos en este teléfono
      </h2>

      {estado === 'encendido' && (
        <>
          <p className="hint" style={{ margin: '0 0 12px' }}>
            Te avisamos cuando {nombreOtro} anota un gasto, aunque tengas la app cerrada. Tus gastos personales no
            avisan nada: no aparecen en la pantalla de bloqueo de nadie.
          </p>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-ghost btn-sm" onClick={() => void probar()} disabled={trabajando}>
              {trabajando ? 'Probando...' : 'Probar'}
            </button>
            <button className="btn btn-quiet btn-sm" onClick={() => void alternar()} disabled={trabajando}>
              Apagar los avisos acá
            </button>
          </div>
          {prueba && (
            <p className="hint" style={{ margin: '10px 0 0' }}>
              {prueba}
            </p>
          )}

          {recordatorio && (
            <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--linea)' }}>
              <h2 className="section-title" style={{ margin: '0 0 4px' }}>
                Recordatorio diario
              </h2>
              <p className="hint" style={{ margin: '0 0 12px' }}>
                Un aviso a la hora que elijas, <strong>solo si ese día no anotaste nada compartido</strong>. Si ya
                cargaste algo, no suena.
              </p>

              <div className="row" style={{ gap: 12, alignItems: 'center' }}>
                <label className="row" style={{ gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={recordatorio.enabled}
                    onChange={(e) => void cambiarRecordatorio({ enabled: e.target.checked })}
                  />
                  <span>{recordatorio.enabled ? 'Encendido' : 'Apagado'}</span>
                </label>

                <select
                  className="select"
                  aria-label="Hora del recordatorio"
                  style={{ flex: 1 }}
                  value={recordatorio.hour}
                  disabled={!recordatorio.enabled}
                  onChange={(e) => void cambiarRecordatorio({ hour: Number(e.target.value) })}
                >
                  {HORAS.map((h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </>
      )}

      {estado === 'apagado' && (
        <>
          <p className="hint" style={{ margin: '0 0 12px' }}>
            La notificación del sistema cuando {nombreOtro} anota un gasto, con la app cerrada. Se enciende por
            teléfono.
          </p>
          <button className="btn btn-primary btn-sm" onClick={() => void alternar()} disabled={trabajando}>
            {trabajando ? 'Activando...' : 'Activar los avisos'}
          </button>
        </>
      )}

      {estado === 'bloqueado' && (
        <p className="hint" style={{ margin: 0 }}>
          Los avisos están bloqueados para esta app. Eso se cambia desde el navegador, no desde acá: tocá el candado
          junto a la dirección → Notificaciones → Permitir, y volvé.
        </p>
      )}

      {estado === 'no-soportado' && (
        <p className="hint" style={{ margin: 0 }}>
          Este navegador no puede mostrar avisos. En iPhone hay que instalar la app primero: Compartir → Agregar a
          inicio, y abrirla desde ahí.
        </p>
      )}

      {estado === 'sin-configurar' && (
        <p className="hint" style={{ margin: 0 }}>
          Falta configurar las claves de notificaciones en el proyecto. Está explicado en el README.
        </p>
      )}

      {error && <p className="error-text">{error}</p>}
    </section>
  )
}
