import { ipcMain } from 'electron'
import type { Store } from '../../persistence/loading-store/store'
import { isBackgroundLaunch } from '../../window/activation/foreground-activation-policy'
import {
  createOrFocusCompanionHubWindow,
  isCompanionHubWindowRenderer
} from '../../window/companion-hub-window'
import { getTrustedUIRendererWindow, isTrustedUIRenderer } from '../ui'
import { discoverStudioOfficialCliModels } from './studio-cli-models-ipc'
import { executeStudioOfficialCliSlashCommand } from './studio-cli-slash-ipc'

// Fork: IPC handlers bridging the main Antigravity Studio window and the detached Companion Hub window.

export function registerCompanionHubWindowHandlers(store: Store): void {
  ipcMain.removeHandler('companionHub:openWindow')
  ipcMain.removeHandler('companionHub:focusStudioWindow')
  ipcMain.removeHandler('companionHub:runCliSlashCommand')
  ipcMain.removeHandler('companionHub:discoverCliModels')

  ipcMain.handle('companionHub:openWindow', (event, section?: unknown): void => {
    if (isTrustedUIRenderer(event.sender) || isCompanionHubWindowRenderer(event.sender)) {
      createOrFocusCompanionHubWindow(store, section)
    }
  })

  ipcMain.handle('companionHub:focusStudioWindow', (event): void => {
    if (!isCompanionHubWindowRenderer(event.sender) && !isTrustedUIRenderer(event.sender)) {
      return
    }
    const studioWindow = getTrustedUIRendererWindow()
    if (!studioWindow || studioWindow.isDestroyed()) {
      return
    }
    if (studioWindow.isMinimized()) {
      studioWindow.restore()
    }
    if (!isBackgroundLaunch()) {
      studioWindow.focus()
    }
  })

  ipcMain.handle('companionHub:runCliSlashCommand', async (event, payload?: unknown) => {
    if (!isTrustedUIRenderer(event.sender) && !isCompanionHubWindowRenderer(event.sender)) {
      throw new Error('Unauthorized renderer')
    }
    return executeStudioOfficialCliSlashCommand(payload)
  })

  ipcMain.handle('companionHub:discoverCliModels', async (event, agent?: unknown) => {
    if (!isTrustedUIRenderer(event.sender) && !isCompanionHubWindowRenderer(event.sender)) {
      throw new Error('Unauthorized renderer')
    }
    return discoverStudioOfficialCliModels(agent)
  })
}
