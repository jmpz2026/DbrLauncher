import type { LiteProposalAnswer } from './perf'

// Variante del modpack a sincronizar (comparten Forge/MC, distinto set de mods).
// 'experimental' = mods en pruebas para que los jugadores los testeen; no es para el servidor.
export type ModpackVariant = 'full' | 'lite' | 'experimental'

// Ajustes del launcher (persistidos en userData/settings.json).
export interface LauncherSettings {
  ramGb: number
  width: number
  height: number
  fullscreen: boolean
  jvmArgs: string // argumentos JVM extra separados por espacios
  jvmArgsMigrated: boolean // true tras aplicar (una vez) los flags GC por defecto a usuarios viejos
  modpackVariant: ModpackVariant // 'full' (por defecto) | 'lite' | 'experimental'
  autoSyncMods: boolean // sincronizar/actualizar mods al dar Jugar (por defecto true)
  // Aplicar la configuración recomendada (archivos `once` del manifest) en la próxima sync.
  // Lo activa el jugador al cambiar de variante si acepta el aviso; la sync lo consume.
  modpackSeedPending: boolean
  // Hay un cambio de variante sin sincronizar: obliga a sincronizar en el próximo Jugar aunque
  // el jugador tenga apagada la actualización automática de mods (si no, jugaría con los mods
  // de la otra variante). La sync lo consume.
  modpackSyncPending: boolean
  // Respuesta a la propuesta de pasar a Lite por hardware (main/perf): sale una sola vez.
  liteProposal: LiteProposalAnswer
  // Idioma de Minecraft elegido en el launcher (es_ES, en_US, pt_BR), o null para seguir al
  // sistema. Manda el lang: de options.txt cuando existe; esto cubre la primera instalación.
  idioma: string | null
  // Música de fondo del launcher (opcional, apagada por defecto) y su volumen 0..1.
  musicaActiva: boolean
  musicaVolumen: number
  // Java elegido a mano (ruta a java.exe/javaw.exe), o null para el gestionado. Solo lo fija el
  // IPC java:elegir tras validar que es Java 8; settings:set no lo acepta (ver main/java).
  javaPersonalizado: string | null
  // javaw sin la marca de Windows 10 para Intel HD 2000/3000 y GMA (main/java/compat.ts):
  // 'auto' lo usa si detecta esa gráfica, 'on' siempre, 'off' nunca.
  compatIntel: CompatIntel
}

export type CompatIntel = 'auto' | 'on' | 'off'

/**
 * Flags GC por defecto (los mismos que el launcher oficial de Mojang para Java 8 / G1).
 * Dan FPS más suave (menos tirones), no más FPS máximos. Buen punto de partida seguro.
 */
export const DEFAULT_JVM_ARGS =
  '-XX:+UnlockExperimentalVMOptions -XX:+UseG1GC -XX:G1NewSizePercent=20 ' +
  '-XX:G1ReservePercent=20 -XX:MaxGCPauseMillis=50 -XX:G1HeapRegionSize=8M'

/**
 * Default anterior, con regiones de 32 MB: con 1,5 GB son 48 regiones y la carga hacía Full GC
 * de ~375 ms (DbrOptimizer docs/perf/debil-ab.md). Quien lo tenga sin tocar pasa al nuevo.
 */
export const OLD_DEFAULT_JVM_ARGS_32M =
  '-XX:+UnlockExperimentalVMOptions -XX:+UseG1GC -XX:G1NewSizePercent=20 ' +
  '-XX:G1ReservePercent=20 -XX:MaxGCPauseMillis=50 -XX:G1HeapRegionSize=32M'

export const DEFAULT_SETTINGS: LauncherSettings = {
  ramGb: 3,
  width: 854,
  height: 480,
  fullscreen: false,
  jvmArgs: DEFAULT_JVM_ARGS,
  jvmArgsMigrated: false,
  modpackVariant: 'full',
  autoSyncMods: true,
  modpackSeedPending: false,
  modpackSyncPending: false,
  liteProposal: 'none',
  idioma: null,
  musicaActiva: false,
  musicaVolumen: 0.05,
  javaPersonalizado: null,
  compatIntel: 'auto'
}

/** RAM mínima asignable al juego (GB). */
export const MIN_RAM_GB = 2

/** RAM (GB) que se reserva para el SO al calcular el máximo asignable al juego. */
export const RAM_HEADROOM_GB = 2

/** Límites de RAM calculados según la memoria física del equipo (main → renderer). */
export interface RamLimits {
  totalGb: number
  maxGb: number
}
