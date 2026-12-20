import { BrowserWindow, dialog, ipcMain } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { basename, dirname, join } from 'path'
import type { JavaInfo, JavaProgress, JavaResult, JavaEleccion } from '../../shared/java'
import { currentPlatform } from './platform'
import { installJava, verifyJava } from './install'
import { getRuntimeDir, getRuntimeInfoFile } from './paths'
import { asegurarJavawCompat } from './compat'
import { gpuSinDriverWin10 } from './gpu'
import { errMsg } from '../errors'
import { loadSettings, saveSettings } from '../settings'
import { tr } from '../idioma'

let cached: JavaInfo | null | undefined
// Instalación en curso: dos ensureJava a la vez borraban la carpeta que el otro extraía.
let installing: Promise<JavaInfo> | null = null

/** JRE ya instalado (lee el marcador y comprueba que el ejecutable sigue ahí), o null. */
function getJavaInfo(): JavaInfo | null {
  if (cached !== undefined) return cached
  try {
    const info = JSON.parse(readFileSync(getRuntimeInfoFile(), 'utf-8')) as JavaInfo
    cached = existsSync(info.path) ? info : null
  } catch {
    cached = null
  }
  return cached
}

/**
 * Garantiza un JRE 8 disponible: usa el cacheado (si el ejecutable sigue ahí) o lo descarga.
 * Con `force` lo baja de nuevo aunque exista (botón «Reinstalar», JRE roto a medias).
 */
export async function ensureJava(onProgress: (p: JavaProgress) => void, force = false): Promise<JavaInfo> {
  if (installing) return installing
  const existing = force ? null : getJavaInfo()
  if (existing && existsSync(existing.path)) return existing
  cached = undefined // marcador obsoleto (ejecutable borrado): reinstalar
  installing ??= install(onProgress).finally(() => (installing = null))
  return installing
}

async function install(onProgress: (p: JavaProgress) => void): Promise<JavaInfo> {
  const pl = currentPlatform()
  const { javaPath, version } = await installJava(getRuntimeDir(), pl, onProgress)
  const info: JavaInfo = { path: javaPath, version, os: pl.os, arch: pl.arch }

  mkdirSync(dirname(getRuntimeInfoFile()), { recursive: true })
  writeFileSync(getRuntimeInfoFile(), JSON.stringify(info), 'utf-8')
  cached = info
  return info
}

/**
 * Ejecutable con el que se lanza el juego y si va con el modo de compatibilidad Intel.
 * - Java elegido a mano: se usa tal cual (su javaw.exe en Windows), sin parche: es del jugador.
 * - Gestionado: javaw.exe, o javaw-compat.exe si `compatIntel` lo pide (ver compat.ts).
 * Si el Java manual ya no existe, error claro: no se vuelve en silencio al gestionado.
 */
export async function javaParaLanzar(
  onProgress: (p: JavaProgress) => void
): Promise<{ exe: string; compat: boolean }> {
  const s = loadSettings()
  if (s.javaPersonalizado) {
    if (!existsSync(s.javaPersonalizado)) {
      throw new Error(tr('err.java_manual_falta', { ruta: s.javaPersonalizado }))
    }
    return { exe: aJavaw(s.javaPersonalizado), compat: false }
  }
  const java = await ensureJava(onProgress)
  const javaw = aJavaw(java.path)
  if (process.platform !== 'win32') return { exe: javaw, compat: false }
  const quiere = s.compatIntel === 'on' || (s.compatIntel === 'auto' && (await gpuSinDriverWin10()))
  if (!quiere) return { exe: javaw, compat: false }
  try {
    const compat = asegurarJavawCompat(javaw)
    return compat ? { exe: compat, compat: true } : { exe: javaw, compat: false }
  } catch {
    return { exe: javaw, compat: false } // sin permiso de escritura u otro fallo: lanzar normal
  }
}

/**
 * En Windows, lanzar con javaw.exe (sin consola). NO usar java.exe con windowsHide: pondría
 * SW_HIDE en el arranque y LWJGL2 crea la ventana del juego OCULTA.
 */
function aJavaw(javaPath: string): string {
  return process.platform === 'win32' ? javaPath.replace(/java\.exe$/i, 'javaw.exe') : javaPath
}

/**
 * El jugador elige su Java con el diálogo nativo. Se guarda la ruta a java.exe (con él se valida
 * `-version`; javaw no escribe nada sin consola). Solo se acepta Java 8.
 */
async function elegirJava(win: BrowserWindow | null): Promise<JavaEleccion> {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java'
  const opts: Electron.OpenDialogOptions = {
    title: tr('ajustes.java_elegir_titulo'),
    properties: ['openFile'],
    filters: process.platform === 'win32' ? [{ name: 'Java', extensions: ['exe'] }] : []
  }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (r.canceled || !r.filePaths[0]) return { ok: false, error: '' }
  let ruta = r.filePaths[0]
  const nombre = basename(ruta).toLowerCase()
  if (nombre === 'javaw.exe') ruta = join(dirname(ruta), 'java.exe')
  else if (nombre !== exe) return { ok: false, error: tr('err.java_manual_no_exe') }
  if (!existsSync(ruta)) return { ok: false, error: tr('err.java_manual_no_exe') }
  try {
    const version = await verifyJava(ruta)
    saveSettings({ javaPersonalizado: ruta })
    return { ok: true, ruta, version }
  } catch (e) {
    return { ok: false, error: errMsg(e) }
  }
}

/** Registra los handlers IPC del runtime de Java. */
export function registerJava(): void {
  ipcMain.handle('java:get', (): JavaInfo | null => getJavaInfo())
  ipcMain.handle('java:ensure', async (e, force?: unknown): Promise<JavaResult> => {
    try {
      const info = await ensureJava((p) => e.sender.send('java:progress', p), force === true)
      return { ok: true, info }
    } catch (err) {
      return { ok: false, error: errMsg(err) }
    }
  })
  ipcMain.handle('java:elegir', (e): Promise<JavaEleccion> => elegirJava(BrowserWindow.fromWebContents(e.sender)))
  ipcMain.handle('java:quitarManual', (): void => {
    saveSettings({ javaPersonalizado: null })
  })
}
