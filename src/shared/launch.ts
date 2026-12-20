// Tipos del lanzador de Minecraft/Forge.

export type LaunchPhase =
  | 'java'
  | 'version'
  | 'libraries'
  | 'assets'
  | 'client'
  | 'launching'
  | 'running'

export interface LaunchProgress {
  phase: LaunchPhase
  percent?: number // 0-100 en fases con conteo
  detail?: string // archivo/acción en curso
}

export type LaunchState = 'running' | 'exited' | 'error'

export interface LaunchStatus {
  state: LaunchState
  code?: number // código de salida del proceso
  error?: string
  logTail?: string // últimas líneas del log del juego cuando sale con error (crash)
  causa?: 'pixel_format' // crash reconocido: driver sin OpenGL acelerado (Intel antigua)
  compat?: boolean // se lanzó con javaw-compat.exe (modo de compatibilidad Intel)
}

export type LaunchResult = { ok: true } | { ok: false; error: string }
