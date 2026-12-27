import { afterAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { deflateRawSync } from 'zlib'
import { extractZip as extraer } from '../src/main/java/zip'

// Aquí extractZip es síncrono: envuelto, un error llega como rechazo, igual que en el launcher de PC.
const extractZip = async (...a: Parameters<typeof extraer>): Promise<void> => extraer(...a)
const dir = mkdtempSync(join(tmpdir(), 'zip-test-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Un zip mínimo. `metodo` 8 comprime; cualquier otro guarda los bytes tal cual. */
function zip(entradas: [nombre: string, datos: string, metodo?: number][]): string {
  const locales: Buffer[] = []
  const central: Buffer[] = []
  let off = 0
  for (const [nombre, texto, metodo = 8] of entradas) {
    const n = Buffer.from(nombre)
    const datos = metodo === 8 ? deflateRawSync(texto) : Buffer.from(texto)
    const l = Buffer.alloc(30)
    l.writeUInt32LE(0x04034b50, 0)
    l.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(metodo, 10)
    c.writeUInt32LE(datos.length, 20)
    c.writeUInt16LE(n.length, 28)
    c.writeUInt32LE(off, 42)
    locales.push(l, n, datos)
    central.push(c, n)
    off += 30 + n.length + datos.length
  }
  const fin = Buffer.alloc(22)
  fin.writeUInt32LE(0x06054b50, 0)
  fin.writeUInt16LE(entradas.length, 10)
  fin.writeUInt32LE(off, 16)
  const f = join(dir, `${Math.random()}.zip`)
  writeFileSync(f, Buffer.concat([...locales, ...central, fin]))
  return f
}

test('extrae comprimido y guardado, crea carpetas y respeta exclude', async () => {
  const out = join(dir, 'bien')
  await extractZip(
    zip([
      ['a/b.txt', 'hola'],
      ['c.txt', 'crudo', 0],
      ['META-INF/X', 'no']
    ]),
    out,
    ['META-INF/']
  )
  expect(readFileSync(join(out, 'a/b.txt'), 'utf8')).toBe('hola')
  expect(readFileSync(join(out, 'c.txt'), 'utf8')).toBe('crudo')
  expect(existsSync(join(out, 'META-INF'))).toBe(false)
})

test('una entrada con ../ no sale de la carpeta', async () => {
  await expect(extractZip(zip([['../fuera.txt', 'x']]), join(dir, 'mal'))).rejects.toThrow('Ruta insegura')
  expect(existsSync(join(dir, 'fuera.txt'))).toBe(false)
})

test('archivo que no es zip o método desconocido: error', async () => {
  const f = join(dir, 'no.zip')
  writeFileSync(f, 'esto no es un zip, es un texto de más de 22 bytes')
  await expect(extractZip(f, join(dir, 'x'))).rejects.toThrow('ZIP inválido')
  await expect(extractZip(zip([['a', 'x', 12]]), join(dir, 'x'))).rejects.toThrow('no soportado')
})
