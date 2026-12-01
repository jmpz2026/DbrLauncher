import { ipcMain } from 'electron'
import { CONFIG } from '../../shared/config'
import type { ServerStatus } from '../../shared/status'
import { pingServer } from './ping'


export function registerStatus(): void {
  // Primero el dominio; si no responde, la IP de respaldo.
  ipcMain.handle('status:ping', async (): Promise<ServerStatus> => {
    const s = await pingServer(CONFIG.serverHost, CONFIG.serverPort)
    return s.online ? s : pingServer(CONFIG.serverFallbackHost, CONFIG.serverPort)
  })
}
