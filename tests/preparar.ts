// Lo carga bunfig.toml antes de cada test: la lógica del main importa `electron`, que fuera de
// Electron no existe. Lo que sí necesita Electron de verdad se prueba con `npm run itest`.
import { mock } from 'bun:test'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const datos = mkdtempSync(join(tmpdir(), 'dbrlauncher-test-'))
mock.module('electron', () => ({
  app: { getPath: () => datos, getLocale: () => 'es-ES', getVersion: () => '0.0.0', isPackaged: false, on: () => {} },
  net: {},
  session: {},
  shell: {},
  ipcMain: { on: () => {}, handle: () => {} },
  BrowserWindow: class {},
  safeStorage: { isEncryptionAvailable: () => false }
}))
