// Tipos del runtime de Java gestionado por el launcher.

export interface JavaInfo {
  path: string // ruta al ejecutable java/java.exe
  version: string // ej. "1.8.0_412"
  os: string
  arch: string
}

export interface JavaProgress {
  phase: 'download' | 'extract' | 'verify'
  percent?: number // solo en 'download'
}

export type JavaResult = { ok: true; info: JavaInfo } | { ok: false; error: string }

/** Resultado de elegir un Java a mano (vacío y ok false si el jugador canceló el diálogo). */
export type JavaEleccion = { ok: true; ruta: string; version: string } | { ok: false; error: string }
