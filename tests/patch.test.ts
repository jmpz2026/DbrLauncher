import { afterAll, beforeEach, expect, mock, test } from 'bun:test'
import { createHash } from 'crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// La red es lo único falso: sirve el parche de `respuesta` y anota qué se pidió.
let respuesta: { ok: boolean; body: Buffer } = { ok: false, body: Buffer.alloc(0) }
let pedidos: string[] = []
const real = await import('../src/main/http')
mock.module('../src/main/http', () => ({
  ...real,
  httpRequest: async (url: string) => {
    pedidos.push(url)
    return respuesta
  }
}))
const { modKey, tryPatch } = await import('../src/main/sync/patch')

const sha = (b: Buffer): string => createHash('sha1').update(b).digest('hex')
const i64 = (n: number): Buffer => {
  const b = Buffer.alloc(8)
  b.writeBigInt64BE(BigInt(n))
  return b
}
const copiar = (off: number, len: number): Buffer => Buffer.concat([Buffer.from([1]), i64(off), i64(len)])
const datos = (s: string): Buffer => Buffer.concat([Buffer.from([2]), i64(s.length), Buffer.from(s)])
const parche = (nuevo: Buffer, ...ops: Buffer[]): Buffer =>
  Buffer.concat([Buffer.from('DBRP'), Buffer.from([1]), Buffer.from(sha(nuevo), 'hex'), i64(nuevo.length), ...ops])

let dir: string
let viejo: string
const VIEJO = Buffer.from('contenido viejo del jar')
const NUEVO = Buffer.from('contenido NUEVO del jar')
const BUENO = parche(NUEVO, copiar(0, 10), datos('NUEVO'), copiar(15, 8))
const dirs: string[] = []

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'patch-test-'))
  dirs.push(dir)
  viejo = join(dir, 'Pack-1.0.jar')
  writeFileSync(viejo, VIEJO)
  pedidos = []
})
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const aplicar = (): Promise<boolean> =>
  tryPatch(join(dir, 'Pack-1.1.jar'), sha(NUEVO), [viejo], ['https://a/'], () => {})

test('modKey empareja versiones del mismo jar y no mezcla carpetas', () => {
  expect(modKey('mods/DbrServerPack-5.5.0.jar')).toBe('mods/dbrserverpack')
  expect(modKey('mods/DbrServerPack-6.17.0.jar')).toBe(modKey('mods/dbrserverpack_v5.jar'))
  expect(modKey('config/X-1.jar')).not.toBe(modKey('mods/X-1.jar'))
})

test('un parche bueno reconstruye el jar byte a byte', async () => {
  respuesta = { ok: true, body: BUENO }
  expect(await aplicar()).toBe(true)
  expect(readFileSync(join(dir, 'Pack-1.1.jar'))).toEqual(NUEVO)
  expect(pedidos).toEqual([`https://a/${sha(VIEJO)}-${sha(NUEVO)}.dbrpatch`])
})

test('sin parche publicado: false', async () => {
  respuesta = { ok: false, body: Buffer.alloc(0) }
  expect(await aplicar()).toBe(false)
})

const otraVersion = Buffer.from(BUENO)
otraVersion[4] = 9
test.each([
  ['basura', Buffer.from('nada')],
  ['otra versión del formato', otraVersion],
  ['cortado', BUENO.subarray(0, 60)],
  ['COPY fuera del archivo', parche(NUEVO, copiar(1000, 23))],
  ['más largo de lo que declara', parche(NUEVO, datos('x'.repeat(500)))],
  ['contenido que no da el sha1', parche(NUEVO, datos('y'.repeat(NUEVO.length)))]
])('parche malo (%s): false y no deja archivos a medias', async (_que, body) => {
  respuesta = { ok: true, body }
  expect(await aplicar()).toBe(false)
  expect(readdirSync(dir)).toEqual(['Pack-1.0.jar'])
})
