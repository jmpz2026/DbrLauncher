import { app } from 'electron'
import { execFile } from 'child_process'
import { release } from 'os'

/**
 * ¿Hace falta el `javaw-compat.exe` (ver compat.ts)? Solo en Windows 10/11 con una Intel cuyo
 * driver no es de Windows 10: HD 2000/3000 (Sandy Bridge), "HD Graphics" sin número (Ironlake) o
 * GMA. HD 2500/4000 en adelante tienen driver de Windows 10 y no lo necesitan.
 */

/** Device IDs de Intel (vendor 0x8086) sin driver de Windows 10: Ironlake y Sandy Bridge. */
const IDS_SIN_WIN10 = new Set([0x0042, 0x0046, 0x0102, 0x0106, 0x010a, 0x0112, 0x0116, 0x0122, 0x0126])

/** Windows 10 u 11 (ambos dan 10.x en os.release()). */
export function esWin10OMas(rel = release()): boolean {
  return process.platform === 'win32' && Number(rel.split('.')[0]) >= 10
}

/** Por el nombre de la GPU (texto de Chromium o de WMI, en minúsculas o no). */
export function nombreSinWin10(nombre: string): boolean {
  const t = nombre.toLowerCase()
  if (!t.includes('intel')) return false
  if (/\bgma\b|\bq35\b|\bg41\b|\bg45\b/.test(t)) return true
  const m = /hd graphics(?:\s+(\d{3,4}))?(?!\s*\d)/.exec(t)
  if (!m) return false
  return !m[1] || m[1] === '2000' || m[1] === '3000'
}

let cache: Promise<boolean> | null = null

/** Detección con caché por sesión. Nunca lanza: si no hay datos, false. */
export function gpuSinDriverWin10(): Promise<boolean> {
  if (!esWin10OMas()) return Promise.resolve(false)
  cache ??= detectar().catch(() => false)
  return cache
}

async function detectar(): Promise<boolean> {
  // Chromium da vendor/device ID aunque la aceleración por hardware esté apagada.
  const info = (await Promise.race([
    app.getGPUInfo('basic'),
    new Promise<null>((r) => setTimeout(() => r(null), 1500))
  ])) as { gpuDevice?: { vendorId?: number; deviceId?: number }[] } | null
  for (const d of info?.gpuDevice ?? []) {
    if (d.vendorId === 0x8086 && d.deviceId !== undefined && IDS_SIN_WIN10.has(d.deviceId)) return true
  }
  if (info && nombreSinWin10(JSON.stringify(info))) return true
  // Respaldo: el nombre que da WMI (PowerShell existe en todo Windows 10/11).
  const nombres = await new Promise<string>((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_VideoController).Name'],
      { timeout: 5000, windowsHide: true },
      (err, out) => resolve(err ? '' : String(out))
    )
  })
  return nombres.split(/\r?\n/).some(nombreSinWin10)
}
