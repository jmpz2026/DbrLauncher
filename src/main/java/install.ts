import { spawn } from 'child_process'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'fs'
import { basename, join } from 'path'
import type { JavaProgress } from '../../shared/java'
import { httpRequest } from '../http'
import { adoptiumUrl, type JrePlatform } from './platform'
import { extractZip } from './zip'
import { tr } from '../idioma'

type OnProgress = (p: JavaProgress) => void

/**
 * Descarga el archivo del JRE con progreso por bytes, directo a disco (~40 MB que no pasan por
 * memoria). Si un corte lo deja a medias, el siguiente intento sigue desde ahí con `Range`.
 */
async function downloadArchive(
  pl: JrePlatform,
  destFile: string,
  onProgress: OnProgress
): Promise<void> {
  const url = adoptiumUrl(pl)
  const res = await httpRequest(url, {
    toFile: destFile,
    onProgress: (received, total) => {
      if (total > 0) onProgress({ phase: 'download', percent: Math.round((received / total) * 100) })
    }
  })
  if (!res.ok) throw new Error(tr('err.java_descarga', { status: res.status }))
}

/**
 * Extrae el archivo a destDir.
 * - .tar.gz/.tgz (JRE de mac/linux) → `tar` del sistema (siempre presente en unix).
 * - .zip/.jar (JRE de Windows y natives de todas las plataformas) → extractor Node puro,
 *   para NO depender del `tar.exe` del SO, ausente en Windows anteriores a 10 build 1803.
 * `exclude` acepta patrones tipo manifest ('META-INF/') que se omiten de la extracción.
 */
export function extractArchive(
  archiveFile: string,
  destDir: string,
  exclude: string[] = []
): Promise<void> {
  mkdirSync(destDir, { recursive: true })
  const lower = archiveFile.toLowerCase()
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) {
    return extractTarGz(archiveFile, destDir, exclude)
  }
  return extractZip(archiveFile, destDir, exclude)
}

/** Extrae .tar.gz con el `tar` del sistema. Solo mac/linux (unix siempre trae tar). */
function extractTarGz(archiveFile: string, destDir: string, exclude: string[]): Promise<void> {
  const excludeArgs = exclude.flatMap((e) => ['--exclude', e.endsWith('/') ? `${e}*` : e])
  return new Promise((resolve, reject) => {
    const p = spawn('tar', ['-xf', archiveFile, '-C', destDir, ...excludeArgs])
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', (e) => reject(new Error(`No se pudo ejecutar tar: ${e.message}`)))
    p.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`Fallo al extraer (tar ${code}): ${err}`))
    )
  })
}

/** Busca el ejecutable java dentro de una carpeta bin/ (BFS con profundidad limitada). */
export function locateJava(root: string): string | null {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java'
  const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }]
  while (queue.length) {
    const { dir, depth } = queue.shift()!
    if (depth > 6) continue
    let entries: import('fs').Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      const full = join(dir, e.name)
      if (e.isDirectory()) queue.push({ dir: full, depth: depth + 1 })
      else if (e.isFile() && e.name === exe && basename(dir) === 'bin') return full
    }
  }
  return null
}

/** Ejecuta `java -version` y confirma que es Java 8. Devuelve la versión detectada. */
export function verifyJava(javaPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(javaPath, ['-version'])
    // Un java.exe que se cuelga (antivirus escaneándolo, JRE roto) no puede bloquear el launch.
    const timer = setTimeout(() => {
      p.kill()
      reject(new Error('java -version no respondió en 15 s'))
    }, 15_000)
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (out += d)) // java -version escribe en stderr
    p.on('error', (e) => {
      clearTimeout(timer)
      reject(new Error(`No se pudo ejecutar java: ${e.message}`))
    })
    p.on('close', () => {
      clearTimeout(timer)
      if (!/(^|[^\d])1\.8\./.test(out)) {
        reject(new Error(tr('err.java_no_8', { detalle: out.split('\n')[0] })))
        return
      }
      const m = out.match(/version "([^"]+)"/)
      resolve(m ? m[1] : '1.8')
    })
  })
}

/** Descarga + extrae + localiza + verifica el JRE 8 en destDir. Núcleo puro (sin electron). */
export async function installJava(
  destDir: string,
  pl: JrePlatform,
  onProgress: OnProgress
): Promise<{ javaPath: string; version: string }> {
  mkdirSync(destDir, { recursive: true })
  const archive = join(destDir, `jre8.${pl.ext}`)

  onProgress({ phase: 'download', percent: 0 })
  await downloadArchive(pl, archive, onProgress)

  onProgress({ phase: 'extract' })
  const extractDir = join(destDir, 'extracted')
  rmSync(extractDir, { recursive: true, force: true })
  try {
    await extractArchive(archive, extractDir)
  } catch (e) {
    // Un archivo reanudado que no casa (Adoptium publicó otra build entre medias) o corrupto:
    // se borra para que el próximo intento lo baje entero.
    rmSync(archive, { force: true })
    throw e
  }

  const javaPath = locateJava(extractDir)
  if (!javaPath) throw new Error('No se encontró el ejecutable java tras extraer el JRE.')

  onProgress({ phase: 'verify' })
  const version = await verifyJava(javaPath)

  if (existsSync(archive)) rmSync(archive, { force: true })
  return { javaPath, version }
}
