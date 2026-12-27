import { describe, expect, test } from 'bun:test'
import {
  buildHandshake,
  buildStatusRequest,
  flattenMotd,
  readVarInt,
  tryParseStatus,
  writeString,
  writeVarInt
} from '../src/main/status/protocol'

const respuesta = (json: unknown): Buffer => {
  const datos = Buffer.concat([writeVarInt(0), writeString(JSON.stringify(json))])
  return Buffer.concat([writeVarInt(datos.length), datos])
}

describe('VarInt', () => {
  test.each([0, 1, 127, 128, 25565, 2097151, 0x7fffffff, 0xffffffff])('ida y vuelta de %d', (n) => {
    const b = writeVarInt(n)
    expect(readVarInt(b, 0)).toEqual({ value: n, size: b.length })
  })

  test('cortado o de más de 5 bytes: null, sin colgarse', () => {
    expect(readVarInt(Buffer.from([0x80]), 0)).toBeNull()
    expect(readVarInt(Buffer.alloc(10, 0xff), 0)).toBeNull()
  })
})

describe('estado del servidor', () => {
  test('el paquete llega en trozos: null hasta que está completo', () => {
    const todo = respuesta({ players: { online: 7 }, description: 'ñandú' })
    for (let i = 0; i < todo.length; i++) expect(tryParseStatus(todo.subarray(0, i))).toBeNull()
    expect(tryParseStatus(todo)).toEqual({ players: { online: 7 }, description: 'ñandú' })
  })

  test('handshake: longitud declarada, host y puerto', () => {
    const b = buildHandshake('mc.ejemplo.com', 25565)
    const largo = readVarInt(b, 0)!
    expect(b.length).toBe(largo.size + largo.value)
    expect(b.includes('mc.ejemplo.com')).toBe(true)
    expect(b.readUInt16BE(b.length - 3)).toBe(25565)
    expect([...buildStatusRequest()]).toEqual([1, 0])
  })

  test('MOTD en texto, en componentes anidados o ausente', () => {
    expect(flattenMotd('hola')).toBe('hola')
    expect(flattenMotd({ text: 'a', extra: [{ text: 'b', extra: ['c'] }, 'd'] })).toBe('abcd')
    expect(flattenMotd(null)).toBe('')
  })
})
