import { app, ipcMain } from 'electron'
import { spawn } from 'child_process'
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, statSync } from 'fs'
import { join } from 'path'
import { CONFIG } from '../../shared/config'
import type { LaunchProgress, LaunchResult, LaunchStatus } from '../../shared/launch'
import { loadAccount } from '../auth/store'
import { ensureMcToken } from '../auth'
import { javaParaLanzar } from '../java'
import { loadSettings, sanitizeJvmArgs } from '../settings'
import { buildLaunchArgs, type LaunchContext } from './args'
import { mergeVersions, type VersionJson } from './version'
import { fetchVanilla, fetchForge } from './mojang'
import { installLibraries } from './libraries'
import { installAssets } from './assets'
import { errMsg } from '../errors'
import { ensureFile } from '../net'
import { flushHashCache } from '../sync/hash'
import { assetsDir, getGameDir, librariesDir, versionsDir } from './paths'
import { tr } from '../idioma'

type OnProgress = (p: LaunchProgress) => void

/** Devuelve las últimas `lines` líneas del log del juego (para diagnóstico de crashes). */
export function readGameLogTail(lines = 60): string {
  const logPath = join(getGameDir(), 'launcher-game.log')
  if (!existsSync(logPath)) return ''
  // Solo los últimos 64 KB: el log de una partida larga pesa decenas de MB y se lee al arrancar.
  const fd = openSync(logPath, 'r')
  try {
    const size = fstatSync(fd).size
    const len = Math.min(size, 64 * 1024)
    const buf = Buffer.alloc(len)
    readSync(fd, buf, 0, len, size - len)
    const all = buf.toString('utf-8').split(/\r?\n/)
    if (len < size) all.shift() // la primera línea seguramente quedó cortada
    return all.slice(-lines).join('\n').trim()
  } finally {
    closeSync(fd)
  }
}

/**
 * Carpeta de natives. Java 8 + LWJGL2 en Windows no cargan DLLs desde rutas con caracteres fuera
 * de ASCII (usuarios con tilde o ñ, habituales en la comunidad): el juego fallaba con
 * UnsatisfiedLinkError. En ese caso las natives van a %ProgramData%, que siempre es ASCII.
 */
function nativesDirFor(vDir: string, versionId: string): string {
  const normal = join(vDir, 'natives')
  // eslint-disable-next-line no-control-regex
  if (process.platform !== 'win32' || /^[\x00-\x7f]*$/.test(normal)) return normal
  const alt = join(process.env.ProgramData ?? 'C:\\ProgramData', 'DbrLauncher', 'natives', versionId)
  try {
    mkdirSync(alt, { recursive: true })
    return alt
  } catch {
    return normal
  }
}

interface Prepared {
  version: VersionJson
  classpath: string[]
  nativesDir: string
}

/** Descarga versión + client + librerías + natives + assets. Devuelve el classpath. */
async function prepare(onProgress: OnProgress): Promise<Prepared> {
  onProgress({ phase: 'version' })
  const vanilla = await fetchVanilla(CONFIG.minecraft)
  const version = mergeVersions(vanilla, await fetchForge())

  const vDir = join(versionsDir(), version.id)
  const nativesDir = nativesDirFor(vDir, version.id)
  const clientJar = join(vDir, `${version.id}.jar`)

  if (version.downloads?.client) {
    onProgress({ phase: 'client', detail: 'client.jar' })
    await ensureFile(clientJar, version.downloads.client.url, version.downloads.client.sha1)
  }

  const classpath = await installLibraries(version.libraries, librariesDir(), nativesDir, onProgress)
  classpath.push(clientJar)

  if (version.assetIndex) await installAssets(version.assetIndex, assetsDir(), onProgress)
  flushHashCache()

  return { version, classpath, nativesDir }
}

/**
 * Prepara todo y lanza el juego. Resuelve cuando el juego abrió su ventana (true) o cuando
 * salió antes de abrirla (false: crash al arrancar).
 */
export async function launch(
  onProgress: OnProgress,
  onStatus: (s: LaunchStatus) => void
): Promise<boolean> {
  const account = loadAccount()
  if (!account) throw new Error(tr('err.sin_sesion'))

  const settings = loadSettings()
  // Primero la sesión: si la premium caducó, avisar antes de preparar Java y librerías.
  const accessToken = (await ensureMcToken()) ?? '0'
  const jvmExtra = sanitizeJvmArgs(settings.jvmArgs)

  const java = await javaParaLanzar((jp) => onProgress({ phase: 'java', percent: jp.percent }))

  const prep = await prepare(onProgress)
  if (!prep.version.minecraftArguments) {
    throw new Error('El JSON de versión no trae minecraftArguments (formato 1.13+ no soportado).')
  }

  const ctx: LaunchContext = {
    username: account.username,
    uuid: account.uuid.replace(/-/g, ''),
    accessToken,
    userType: account.type === 'premium' ? 'msa' : 'legacy',
    versionName: prep.version.id,
    gameDir: getGameDir(),
    assetsDir: assetsDir(),
    assetIndex: prep.version.assets ?? CONFIG.minecraft,
    nativesDir: prep.nativesDir,
    classpath: prep.classpath,
    mainClass: prep.version.mainClass,
    minecraftArguments: prep.version.minecraftArguments,
    ramGb: settings.ramGb,
    extraJvm: jvmExtra ? jvmExtra.split(' ') : undefined,
    width: settings.width,
    height: settings.height,
    fullscreen: settings.fullscreen
  }

  const args = buildLaunchArgs(ctx)
  onProgress({ phase: 'launching' })

  // El directorio de trabajo debe existir o spawn falla con ENOENT (culpando a java).
  const gameDir = getGameDir()
  mkdirSync(gameDir, { recursive: true })

  // java.exe es javaw.exe en Windows (sin consola; ver javaParaLanzar). stdout/stderr van a un
  // archivo por descriptor (no pipe del padre) y `detached` + `unref` hacen el juego
  // independiente del launcher.
  const exe = java.exe
  const logFd = openSync(join(gameDir, 'launcher-game.log'), 'w')
  const child = spawn(exe, args, {
    cwd: gameDir,
    env: gameEnv(),
    detached: true,
    stdio: ['ignore', logFd, logFd]
  })
  child.unref()

  try {
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', () => {
        onStatus({ state: 'running' })
        resolve()
      })
      child.once('error', (e) => reject(new Error(tr('err.java_iniciar', { detalle: e.message }))))
    })
  } finally {
    closeSync(logFd) // el proceso hijo mantiene su propio handle del archivo
  }

  // Salida con código != 0 = crash: adjuntamos el final del log para diagnóstico en la UI.
  const salida = new Promise<void>((resolve) => {
    child.on('exit', (code) => {
      const exitCode = code ?? -1
      const logTail = exitCode !== 0 ? readGameLogTail() : undefined
      const causa = exitCode !== 0 && logContiene(PIXEL_FORMAT) ? 'pixel_format' : undefined
      onStatus({ state: 'exited', code: exitCode, logTail, causa, compat: java.compat })
      resolve()
    })
  })

  // No resolver (y que el launcher se cierre) hasta que el juego pase la creación de la ventana:
  // un crash de OpenGL al arrancar ("Pixel format not accelerated") se vería solo en el log.
  return Promise.race([
    salida.then(() => false),
    ventanaCreada(join(gameDir, 'launcher-game.log')).then(() => true)
  ])
}

/**
 * Busca en el log entero del juego (hasta 8 MB). El crash report pone la causa arriba y la lista
 * de mods debajo, así que no basta con las últimas líneas.
 */
function logContiene(re: RegExp): boolean {
  try {
    const p = join(getGameDir(), 'launcher-game.log')
    if (statSync(p).size > 8 * 1024 * 1024) return false
    return re.test(readFileSync(p, 'utf-8'))
  } catch {
    return false
  }
}

/** Driver sin OpenGL acelerado para este proceso (Intel antigua en Windows 10, sobre todo). */
const PIXEL_FORMAT = /Pixel format not accelerated/i
/** Líneas que salen después de Display.create(): la ventana ya existe. */
const VENTANA_LISTA = /Forge Mod Loader has identified \d+ mods|Reloading ResourceManager/
const ESPERA_MAX_MS = 90_000

/**
 * Lee el log del juego cada segundo, solo lo nuevo, hasta ver que la ventana se creó o hasta
 * ESPERA_MAX_MS (equipos lentos tardan en llegar ahí, pero tampoco se espera para siempre).
 */
function ventanaCreada(logPath: string): Promise<void> {
  return new Promise((resolve) => {
    let leido = 0
    let resto = ''
    const fin = Date.now() + ESPERA_MAX_MS
    const t = setInterval(() => {
      if (Date.now() > fin) return terminar()
      try {
        const fd = openSync(logPath, 'r')
        try {
          const size = fstatSync(fd).size
          if (size <= leido) return
          const buf = Buffer.alloc(Math.min(size - leido, 1024 * 1024))
          readSync(fd, buf, 0, buf.length, leido)
          leido += buf.length
          const texto = resto + buf.toString('utf-8')
          const corte = texto.lastIndexOf('\n')
          resto = corte >= 0 ? texto.slice(corte + 1) : texto
          if (VENTANA_LISTA.test(texto)) terminar()
        } finally {
          closeSync(fd)
        }
      } catch {
        /* el log aún no existe o está bloqueado: siguiente vuelta */
      }
    }, 1000)
    function terminar(): void {
      clearInterval(t)
      resolve()
    }
  })
}

/**
 * Entorno del juego. Dentro de un AppImage, LD_LIBRARY_PATH y LD_PRELOAD apuntan a las librerías
 * empaquetadas con Electron; Java las heredaba y LWJGL/OpenAL/GTK podían cargar versiones que no
 * son las del sistema y fallar al abrir la ventana o el audio.
 */
function gameEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  if (process.platform === 'linux' && env.APPIMAGE) {
    delete env.LD_LIBRARY_PATH
    delete env.LD_PRELOAD
  }
  return env
}

/** Registra el handler IPC de lanzamiento. */
export function registerLaunch(): void {
  let launching = false
  ipcMain.handle('launch:start', async (e): Promise<LaunchResult> => {
    // Un doble clic en Jugar no debe arrancar dos juegos.
    if (launching) return { ok: false, error: tr('err.lanzando') }
    launching = true
    try {
      const juegoVivo = await launch(
        (p) => e.sender.send('launch:progress', p),
        (s) => e.sender.send('launch:status', s)
      )
      // MC abrió su ventana y es un proceso independiente (detached/unref): cerramos el
      // launcher para liberar toda su RAM durante la partida. Si el juego ya salió (crash al
      // arrancar), el launcher se queda para mostrar el aviso. Pequeño margen para que el
      // renderer muestre el estado "iniciado" antes de salir.
      if (juegoVivo) setTimeout(() => app.quit(), 2000)
      return { ok: true }
    } catch (err) {
      const error = errMsg(err)
      if (!e.sender.isDestroyed()) e.sender.send('launch:status', { state: 'error', error })
      return { ok: false, error }
    } finally {
      launching = false
    }
  })
}
