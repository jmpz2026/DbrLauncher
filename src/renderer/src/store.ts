import { create } from 'zustand'
import type { Account } from '../../shared/account'
import type { SyncProgress, SyncSummary } from '../../shared/sync'
import type { JavaInfo, JavaProgress } from '../../shared/java'
import type { LaunchProgress } from '../../shared/launch'
import { DEFAULT_JVM_ARGS, type CompatIntel, type LauncherSettings, type ModpackVariant } from '../../shared/settings'
import type { ServerStatus } from '../../shared/status'
import type { UpdateStatus } from '../../shared/update'
import { langDe, t, type Lang } from '../../shared/i18n'

export type Tab = 'home' | 'settings'
export type { Account, AccountType } from '../../shared/account'

// Marca temporal del último ping para no repetirlo en cada cambio de pestaña.
let lastPingAt = 0

// Promesa del pre-calentamiento en curso (Java + sync) para deduplicar con play().
let prewarmPromise: Promise<void> | null = null

// Sube cada vez que cambia algo que invalida una sincronización (la variante del modpack).
// Un sync que arrancó antes del cambio no puede marcar prewarmDone: bajó la variante vieja.
let syncGeneration = 0

// Cambios de ajustes agrupados: un solo IPC cada 300 ms con el patch acumulado, y solo la
// última respuesta se aplica (si no, una respuesta vieja que llega tarde pisa lo tecleado).
let pendingSettings: Partial<LauncherSettings> = {}
let settingsTimer: ReturnType<typeof setTimeout> | null = null
let settingsFlush: Promise<void> | null = null
let settingsSeq = 0

/**
 * ¿Hay que sincronizar antes de jugar? Normalmente manda el interruptor de actualización
 * automática, pero un cambio de variante pendiente (o una config recomendada por aplicar)
 * obliga igualmente: ese interruptor sirve para no bajar mods nuevos, no para acabar jugando
 * con el modpack de la otra variante.
 */
export const mustSync = (s: {
  autoSyncMods: boolean
  modpackSyncPending: boolean
  modpackSeedPending: boolean
}): boolean => s.autoSyncMods || s.modpackSyncPending || s.modpackSeedPending

// Señales de que el último arranque del juego terminó en crash (para avisar al re-abrir).
const CRASH_RE =
  /---- Minecraft Crash Report ----|Exception in thread|A fatal error has been detected|#\s+A fatal error|Pixel format not accelerated/i
/** Driver sin OpenGL acelerado para el proceso (Intel HD 2000/3000 en Windows 10): mismo texto que main. */
const PIXEL_RE = /Pixel format not accelerated/i

interface State {
  tab: Tab
  setTab: (t: Tab) => void

  // Idioma del launcher = idioma del juego (lang: de options.txt). Ver shared/i18n.
  lang: Lang
  idiomaJuego: string | null // lang: de options.txt, null si aún no existe
  loadIdioma: () => Promise<void>
  setIdioma: (lang: Lang) => Promise<void>

  // Sesión
  ready: boolean // ya se consultó la cuenta persistida
  account: Account | null
  setAccount: (a: Account | null) => void
  hydrate: () => Promise<void>
  logout: () => Promise<void>
  /** Sesión premium caducada: vuelve a la pantalla de login sin borrar la cuenta guardada. */
  relogin: () => void

  // Sincronización de mods
  syncing: boolean
  syncProgress: SyncProgress | null
  syncSummary: SyncSummary | null
  syncError: string
  /** La última sync la paró el jugador: no hay error que mostrar, pero tampoco se lanza. */
  syncCancelled: boolean
  startSync: () => Promise<void>
  cancelSync: () => void

  // Lanzamiento
  launching: boolean // preparando/descargando antes de arrancar
  launchProgress: LaunchProgress | null
  launchError: string
  gameRunning: boolean // el proceso de Minecraft está vivo
  play: () => Promise<void> // sync + launch

  // Pre-calentamiento: Java + sync en segundo plano al abrir, para que Jugar sea instantáneo.
  prewarming: boolean
  prewarmDone: boolean // el sync de pre-calentamiento terminó sin error
  prewarm: () => Promise<void>

  // Visor de log / diagnóstico de crashes
  gameLog: string
  logOpen: boolean
  lastCrash: boolean // el último arranque terminó con señales de error
  // Crash reconocido: 'pixel_format' = driver sin OpenGL acelerado (Intel antigua en Win10).
  crashCausa: 'pixel_format' | null
  crashConCompat: boolean // ese arranque ya iba con el modo de compatibilidad Intel
  reintentarConCompat: () => Promise<void>
  openLog: () => Promise<void>
  closeLog: () => void
  dismissCrash: () => void

  // Runtime de Java
  javaInfo: JavaInfo | null
  javaBusy: boolean
  javaProgress: JavaProgress | null
  javaError: string
  loadJava: () => Promise<void>
  ensureJava: (force?: boolean) => Promise<void>
  elegirJava: () => Promise<void>
  quitarJavaManual: () => Promise<void>

  // Ajustes (persistidos)
  ramGb: number
  width: number
  height: number
  fullscreen: boolean
  jvmArgs: string
  modpackVariant: ModpackVariant // 'full' | 'lite' | 'experimental'
  autoSyncMods: boolean // sincronizar mods al dar Jugar
  modpackSeedPending: boolean // aplicar la config recomendada en la próxima sync
  modpackSyncPending: boolean // cambio de variante sin sincronizar todavía
  musicaActiva: boolean // música de fondo del launcher
  musicaVolumen: number // 0..1
  javaPersonalizado: string | null // Java elegido a mano (solo lo fija main tras validarlo)
  compatIntel: CompatIntel // javaw sin marca de Windows 10 para Intel antiguas
  maxRamGb: number // tope asignable según la RAM del equipo (deja headroom al SO)
  totalRamGb: number // RAM física total del equipo (para el aviso)
  loadSettings: () => Promise<void>
  setSetting: (patch: Partial<LauncherSettings>) => Promise<void>
  flushSettings: () => Promise<void>
  setRamGb: (n: number) => void

  // Estado del servidor
  serverStatus: ServerStatus | null
  pinging: boolean
  ping: () => Promise<void>

  // Auto-actualización
  updateStatus: UpdateStatus | null
  setUpdateStatus: (s: UpdateStatus) => void
  installUpdate: () => Promise<boolean>
}

/** Campos de los ajustes persistidos que el store refleja (una sola copia del mapeo). */
function fromSettings(s: LauncherSettings): Partial<State> {
  return {
    ramGb: s.ramGb,
    width: s.width,
    height: s.height,
    fullscreen: s.fullscreen,
    jvmArgs: s.jvmArgs,
    modpackVariant: s.modpackVariant,
    autoSyncMods: s.autoSyncMods,
    modpackSeedPending: s.modpackSeedPending,
    modpackSyncPending: s.modpackSyncPending,
    musicaActiva: s.musicaActiva,
    musicaVolumen: s.musicaVolumen,
    javaPersonalizado: s.javaPersonalizado,
    compatIntel: s.compatIntel
  }
}

export const useStore = create<State>((set, get) => ({
  tab: 'home',
  setTab: (tab) => set({ tab }),

  // Hasta saber el de main, el del navegador (es el mismo locale del sistema).
  lang: langDe(navigator.language),
  idiomaJuego: null,
  loadIdioma: async () => {
    if (!window.dbr?.idioma) return
    const info = await window.dbr.idioma.get()
    set({ lang: info.lang, idiomaJuego: info.juego })
  },
  setIdioma: async (lang) => {
    set({ lang })
    if (!window.dbr?.idioma) return
    const info = await window.dbr.idioma.set(lang)
    set({ lang: info.lang, idiomaJuego: info.juego })
  },

  ready: false,
  account: null,
  setAccount: (account) => set({ account }),
  hydrate: async () => {
    // Antes de mostrar nada: así la primera pantalla ya sale en el idioma del jugador.
    try {
      await get().loadIdioma()
    } catch {
      /* se queda con el del sistema */
    }
    let account: Account | null = null
    try {
      account = (await window.dbr?.auth?.get?.()) ?? null
    } catch {
      account = null
    }
    set({ account, ready: true })
    // La renovación en segundo plano puede cambiar el nombre o marcar la sesión como caducada.
    window.dbr?.auth?.onSessionChanged?.((a) => {
      if (get().account) set({ account: a })
    })
    // Un fallo al cargar ajustes NO debe deslogear al usuario: se queda con los defaults.
    try {
      await get().loadSettings()
    } catch {
      /* defaults */
    }
    // Como el launcher se cierra al lanzar, un crash del juego solo se detecta al re-abrir:
    // inspeccionamos el log del último arranque en busca de señales de error.
    try {
      const log = await window.dbr?.readGameLog?.()
      if (log && CRASH_RE.test(log)) {
        set({ lastCrash: true, gameLog: log, crashCausa: PIXEL_RE.test(log) ? 'pixel_format' : null })
      }
    } catch {
      /* sin log, sin aviso */
    }
  },
  logout: async () => {
    await window.dbr.auth.logout()
    // El pre-calentamiento y el resumen del sync eran de la sesión anterior.
    syncGeneration++
    prewarmPromise = null
    set({ account: null, tab: 'home', prewarmDone: false, syncSummary: null })
  },
  relogin: () => set({ account: null, tab: 'home' }),

  syncing: false,
  syncProgress: null,
  syncSummary: null,
  syncError: '',
  syncCancelled: false,
  startSync: async () => {
    if (!window.dbr?.sync) return
    await get().flushSettings() // la variante elegida hace un momento tiene que estar en el main
    set({ syncing: true, syncError: '', syncCancelled: false, syncSummary: null, syncProgress: null })
    const off = window.dbr.sync.onProgress((p) => set({ syncProgress: p }))
    try {
      const res = await window.dbr.sync.start()
      if (res.ok) set({ syncSummary: res.summary })
      else if (res.cancelled) set({ syncCancelled: true })
      else set({ syncError: res.error })
    } finally {
      off()
      set({ syncing: false, syncProgress: null })
    }
  },
  cancelSync: () => {
    void window.dbr?.sync?.cancel()
  },

  launching: false,
  launchProgress: null,
  launchError: '',
  gameRunning: false,
  play: async () => {
    if (!window.dbr?.launch) return
    // 0) Si hay un pre-calentamiento en curso, esperarlo (evita doble sync / doble Java).
    if (prewarmPromise) await prewarmPromise.catch(() => {})
    // Ajustes recién tocados (RAM, ventana, JVM) tienen que llegar al main antes de lanzar.
    await get().flushSettings()

    // 1) Sincronizar mods (ver mustSync). Si el pre-calentamiento ya sincronizó bien, se salta.
    if (mustSync(get()) && !get().prewarmDone) {
      await get().startSync()
      if (get().syncError || get().syncCancelled) return
    }

    // 2) Preparar + lanzar. El listener de estado vive hasta que el juego termina
    // (el proceso sigue vivo después de que launch.start() resuelva al arrancar).
    set({ launching: true, launchError: '', launchProgress: null, gameRunning: false })
    const offP = window.dbr.launch.onProgress((p) => set({ launchProgress: p }))
    const offS = window.dbr.launch.onStatus((s) => {
      if (s.state === 'running') set({ gameRunning: true, launching: false, launchProgress: null })
      else if (s.state === 'exited') {
        // Crash antes de que el launcher se cierre (p. ej. en dev): el main adjunta el log.
        if (s.code !== 0 && s.logTail) {
          set({ lastCrash: true, gameLog: s.logTail, crashCausa: s.causa ?? null, crashConCompat: !!s.compat })
        }
        set({ gameRunning: false })
        offS()
      } else if (s.state === 'error') {
        set({ launchError: s.error ?? t(get().lang, 'comun.error'), launching: false, gameRunning: false })
        offS()
      }
    })
    try {
      const res = await window.dbr.launch.start()
      if (!res.ok) {
        set({ launchError: res.error })
        offS()
      }
    } catch (e) {
      offS()
      throw e
    } finally {
      offP()
      set({ launching: false })
    }
  },

  prewarming: false,
  prewarmDone: false,
  prewarm: async () => {
    if (prewarmPromise) return prewarmPromise
    const gen = syncGeneration
    const run = async (): Promise<void> => {
      // Java en segundo plano: no-op instantáneo si ya está cacheado en runtime/jre8.
      try {
        await get().ensureJava()
      } catch {
        /* launch reintentará Java si hace falta */
      }
      // Sync silencioso (ver mustSync). Marca prewarmDone si fue limpio, así play() no
      // re-sincroniza; si falló, play lo reintentará y mostrará el error.
      let synced = true
      if (mustSync(get())) {
        await get().startSync()
        synced = !get().syncError && !get().syncCancelled
      }
      // Si mientras sincronizábamos cambió la variante, este resultado ya no vale.
      set({ prewarmDone: synced && gen === syncGeneration })
    }
    set({ prewarming: true })
    prewarmPromise = run().finally(() => set({ prewarming: false }))
    return prewarmPromise
  },

  gameLog: '',
  logOpen: false,
  lastCrash: false,
  openLog: async () => {
    const gameLog = (await window.dbr?.readGameLog?.()) ?? ''
    set({ gameLog, logOpen: true })
  },
  closeLog: () => set({ logOpen: false }),
  dismissCrash: () => set({ lastCrash: false, crashCausa: null, crashConCompat: false }),
  crashCausa: null,
  crashConCompat: false,
  reintentarConCompat: async () => {
    await get().setSetting({ compatIntel: 'on' })
    await get().flushSettings()
    get().dismissCrash()
    await get().play()
  },

  javaInfo: null,
  javaBusy: false,
  javaProgress: null,
  javaError: '',
  loadJava: async () => {
    if (!window.dbr?.java) return
    const javaInfo = await window.dbr.java.get()
    set({ javaInfo })
  },
  ensureJava: async (force = false) => {
    if (!window.dbr?.java) return
    set({ javaBusy: true, javaError: '', javaProgress: null })
    const off = window.dbr.java.onProgress((p) => set({ javaProgress: p }))
    try {
      const res = await window.dbr.java.ensure(force)
      if (res.ok) set({ javaInfo: res.info })
      else set({ javaError: res.error })
    } finally {
      off()
      set({ javaBusy: false, javaProgress: null })
    }
  },
  elegirJava: async () => {
    if (!window.dbr?.java) return
    set({ javaError: '' })
    const res = await window.dbr.java.elegir()
    if (res.ok) set({ javaPersonalizado: res.ruta })
    else if (res.error) set({ javaError: res.error })
  },
  quitarJavaManual: async () => {
    if (!window.dbr?.java) return
    await window.dbr.java.quitarManual()
    set({ javaPersonalizado: null, javaError: '' })
  },

  ramGb: 3,
  width: 854,
  height: 480,
  fullscreen: false,
  jvmArgs: DEFAULT_JVM_ARGS,
  modpackVariant: 'full',
  autoSyncMods: true,
  modpackSeedPending: false,
  modpackSyncPending: false,
  musicaActiva: false,
  musicaVolumen: 0.05,
  javaPersonalizado: null,
  compatIntel: 'auto',
  maxRamGb: 16,
  totalRamGb: 0,
  loadSettings: async () => {
    if (!window.dbr?.settings) return
    const [s, limits] = await Promise.all([
      window.dbr.settings.get(),
      window.dbr.settings.limits()
    ])
    set({ ...fromSettings(s), maxRamGb: limits.maxGb, totalRamGb: limits.totalGb })
  },
  setSetting: async (patch) => {
    set(patch)
    // Cambiar de variante (o pedir aplicar su configuración) invalida el pre-calentamiento:
    // el sync silencioso del arranque ya corrió con la variante anterior, y play() lo da por
    // bueno y se salta la sincronización. Sin esto el cambio no surtía efecto hasta reiniciar
    // el launcher: se jugaba con los mods y la config de la variante vieja.
    if (patch.modpackVariant !== undefined || patch.modpackSeedPending !== undefined) {
      syncGeneration++
      prewarmPromise = null
      set({ prewarmDone: false })
    }
    if (!window.dbr?.settings) return
    pendingSettings = { ...pendingSettings, ...patch }
    if (settingsTimer) clearTimeout(settingsTimer)
    settingsTimer = setTimeout(() => void get().flushSettings(), 300)
  },
  flushSettings: async () => {
    if (settingsTimer) {
      clearTimeout(settingsTimer)
      settingsTimer = null
    }
    if (settingsFlush) await settingsFlush.catch(() => {})
    if (!window.dbr?.settings || Object.keys(pendingSettings).length === 0) return
    const patch = pendingSettings
    pendingSettings = {}
    const seq = ++settingsSeq
    settingsFlush = (async () => {
      const s = await window.dbr.settings.set(patch)
      // Si mientras tanto se tocó otro ajuste, esa respuesta vale más que esta.
      if (seq === settingsSeq && Object.keys(pendingSettings).length === 0) set(fromSettings(s))
    })()
    try {
      await settingsFlush
    } finally {
      settingsFlush = null
    }
  },
  setRamGb: (ramGb) => void get().setSetting({ ramGb }),

  serverStatus: null,
  pinging: false,
  ping: async () => {
    if (!window.dbr?.status) return
    if (get().pinging || Date.now() - lastPingAt < 30_000) return // cachea 30s
    set({ pinging: true })
    try {
      const serverStatus = await window.dbr.status.ping()
      set({ serverStatus })
      lastPingAt = Date.now() // solo tras un ping bueno: si falla, el siguiente reintenta
    } catch {
      /* sin red: se queda el estado anterior */
    } finally {
      set({ pinging: false })
    }
  },

  updateStatus: null,
  setUpdateStatus: (updateStatus) => set({ updateStatus }),
  installUpdate: async () => (await window.dbr?.update?.install()) ?? false
}))
