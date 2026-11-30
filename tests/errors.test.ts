import { describe, expect, it } from 'vitest'
import { friendlyError, isNetworkError, messageOf } from '../src/lib/supabase'

describe('messageOf', () => {
  it('lee los errores de autenticación, que sí son Error', () => {
    expect(messageOf(new Error('Invalid login credentials'))).toBe('Invalid login credentials')
  })

  it('lee los errores de la base, que son objetos planos', () => {
    // Esta es la forma exacta que devuelve Supabase desde PostgREST.
    const postgrest = {
      code: '42883',
      details: null,
      hint: null,
      message: 'function gen_random_bytes(integer) does not exist',
    }
    expect(messageOf(postgrest)).toBe('function gen_random_bytes(integer) does not exist')
  })

  it('nunca devuelve "[object Object]"', () => {
    for (const raro of [{}, { code: 'P0001' }, { foo: 'bar' }, [], 42, true]) {
      expect(messageOf(raro)).not.toContain('[object Object]')
    }
  })

  it('suma los detalles cuando los hay', () => {
    expect(messageOf({ message: 'No anda', details: 'la tabla no existe' })).toBe('No anda · la tabla no existe')
  })

  it('tolera null y undefined', () => {
    expect(messageOf(null)).toBe('')
    expect(messageOf(undefined)).toBe('')
  })
})

describe('friendlyError', () => {
  it('traduce un error de la base sin dejarlo en [object Object]', () => {
    const out = friendlyError({ code: '42501', message: 'No pertenecemos a ese grupo.' })
    expect(out).toBe('No tenés permiso para eso.')
  })

  it('deja pasar nuestros propios mensajes, que ya están escritos para leer', () => {
    expect(friendlyError({ message: 'Ese código venció. Pedile uno nuevo.' })).toBe(
      'Ese código venció. Pedile uno nuevo.',
    )
  })

  it('detecta la falta de red sobre el error, no sobre el texto traducido', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isNetworkError({ message: 'NetworkError when attempting to fetch resource.' })).toBe(true)
    expect(isNetworkError({ message: 'No pertenecemos a ese grupo.' })).toBe(false)
  })
})
