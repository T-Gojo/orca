import { ipcRenderer } from 'electron'
import type { StudioCliModelDiscoveryResult } from '../../../shared/studio/studio-cli-models'
import type {
  StudioCliSlashCommandRequest,
  StudioCliSlashCommandResult
} from '../../../shared/studio/studio-cli-slash-catalog'
import {
  normalizeCompanionHubSection,
  type CompanionHubSection
} from '../../../shared/ui-chrome/companion-route'

export type CompanionHubApi = {
  openWindow: (section?: CompanionHubSection) => Promise<void>
  focusStudioWindow: () => Promise<void>
  onNavigateSection: (listener: (section: CompanionHubSection) => void) => () => void
  runCliSlashCommand: (
    request: StudioCliSlashCommandRequest
  ) => Promise<StudioCliSlashCommandResult>
  discoverCliModels: (agent: string) => Promise<StudioCliModelDiscoveryResult>
}

export const companionHubApi: CompanionHubApi = {
  openWindow: (section) => ipcRenderer.invoke('companionHub:openWindow', section),
  focusStudioWindow: () => ipcRenderer.invoke('companionHub:focusStudioWindow'),
  onNavigateSection: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, raw: unknown): void => {
      listener(normalizeCompanionHubSection(raw))
    }
    ipcRenderer.on('companionHub:navigateSection', handler)
    return () => ipcRenderer.removeListener('companionHub:navigateSection', handler)
  },
  runCliSlashCommand: (request) => ipcRenderer.invoke('companionHub:runCliSlashCommand', request),
  discoverCliModels: (agent) => ipcRenderer.invoke('companionHub:discoverCliModels', agent)
}
