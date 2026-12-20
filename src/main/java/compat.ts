import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

/**
 * Compatibilidad con gráficas Intel antiguas (HD 2000/3000, HD sin número, GMA) en Windows 10/11.
 *
 * Desde 8u60, `javaw.exe` declara en su manifest que soporta Windows 10. Intel no sacó drivers de
 * Windows 10 para esas gráficas, y los drivers de Windows 7/8 que se usan en su lugar niegan el
 * OpenGL acelerado a un proceso que declara Windows 10: el juego se cierra con
 * "Pixel format not accelerated". Java 8u51 funciona porque no lo declara.
 *
 * En vez de bajar un Java viejo (sin certificados al día), se hace una copia `javaw-compat.exe`
 * en la misma carpeta `bin` (así encuentra `jvm.dll`) con esa línea del manifest tapada con
 * espacios. El manifest es XML en UTF-8 dentro del exe: el reemplazo es del mismo largo, no mueve
 * ningún offset del PE. Se pierde la firma Authenticode, que Windows no exige para ejecutarlo.
 */

/** GUID de `supportedOS` para Windows 10 y 11. */
export const WIN10_GUID = '8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a'

export const COMPAT_EXE = 'javaw-compat.exe'

/**
 * Devuelve una copia de `exe` sin el `supportedOS` de Windows 10, o null si no lo trae (Java viejo
 * o un manifest que no se reconoce). Tapa el elemento entero, sea `<supportedOS .../>` o
 * `<supportedOS ...></supportedOS>`. Si el GUID sale más de una vez no toca nada: no se sabría
 * cuál es el manifest.
 */
export function quitarWin10(exe: Buffer): Buffer | null {
  const s = exe.toString('latin1') // 1 byte = 1 carácter: los índices valen para el Buffer
  const re = new RegExp(`<supportedOS\\s+Id\\s*=\\s*"\\{${WIN10_GUID}\\}"\\s*(?:/>|>\\s*</supportedOS>)`, 'gi')
  const hallados = [...s.matchAll(re)]
  if (hallados.length !== 1) return null
  const m = hallados[0]
  const out = Buffer.from(exe)
  out.fill(0x20, m.index!, m.index! + m[0].length)
  return out
}

/** True si el exe declara soporte de Windows 10 (o sea, si el parche le cambiaría algo). */
export function declaraWin10(exe: Buffer): boolean {
  return exe.toString('latin1').toLowerCase().includes(WIN10_GUID)
}

/**
 * Garantiza `javaw-compat.exe` junto a `javawPath` y devuelve su ruta. Se rehace si falta o si el
 * `javaw.exe` original es más nuevo (JRE reinstalado). Devuelve null si el exe no trae el GUID:
 * entonces no hace falta y se lanza el original.
 */
export function asegurarJavawCompat(javawPath: string): string | null {
  const destino = join(dirname(javawPath), COMPAT_EXE)
  if (existsSync(destino) && statSync(destino).mtimeMs >= statSync(javawPath).mtimeMs) return destino
  const parcheado = quitarWin10(readFileSync(javawPath))
  if (!parcheado) return null
  // Escritura atómica: un corte a mitad no deja un exe roto que luego parezca válido.
  writeFileSync(destino + '.tmp', parcheado)
  renameSync(destino + '.tmp', destino)
  return destino
}
