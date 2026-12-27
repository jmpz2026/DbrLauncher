import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { sha1File, sha1FileCached } from '../src/main/sync/hash'

test('la caché se renueva cuando el archivo cambia', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hash-test-'))
  const f = join(dir, 'a')
  writeFileSync(f, 'abc')
  expect(await sha1FileCached(f)).toBe('a9993e364706816aba3e25717850c26c9cd0d89d')
  writeFileSync(f, 'xyz')
  utimesSync(f, new Date(), new Date(Date.now() + 5000)) // mismo tamaño, otra fecha
  expect(await sha1FileCached(f)).toBe(await sha1File(f))
  rmSync(dir, { recursive: true, force: true })
})
