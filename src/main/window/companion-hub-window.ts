import { app, BrowserWindow, nativeTheme, type WebContents } from 'electron'
import { join } from 'node:path'
import { mainI18n, translateMain } from '../i18n/main-i18n'
import type { NativeSettingsProjection } from '../core-desktop/native-settings-projection'
import {
  isBackgroundLaunch,
  showWindowWithoutStealingFocus
} from './activation/foreground-activation-policy'
import { installPrivilegedWindowNavigationPolicy } from './security/privileged-window-navigation'
import {
  stepUIZoomLevel,
  type UIZoomDirection
} from '../../shared/app-lifecycle/windows/ui-zoom-level'
import { wslHostsWindowArguments } from '../wsl/host-lifecycle/wsl-host-gate'
import {
  normalizeCompanionHubSection,
  type CompanionHubSection
} from '../../shared/ui-chrome/companion-route'
import { sendToTrustedUIRenderer } from '../ipc/ui'

// Fork: dedicated detached window for Boards, OpenClaw & Hermes, Bots, AI Vault, Space, and Mobile.

let companionWindow: BrowserWindow | null = null

export function getCompanionHubWindow(): BrowserWindow | null {
  return companionWindow &&
    !companionWindow.isDestroyed() &&
    !companionWindow.webContents.isDestroyed()
    ? companionWindow
    : null
}

export function isCompanionHubWindowRenderer(
  sender: Pick<WebContents, 'id' | 'isDestroyed'>
): boolean {
  const existing = getCompanionHubWindow()
  return Boolean(existing && !sender.isDestroyed() && existing.webContents.id === sender.id)
}

export function zoomCompanionHubWindowIfFocused(direction: UIZoomDirection): boolean {
  const window = getCompanionHubWindow()
  if (!window || !window.isFocused()) {
    return false
  }
  const contents = window.webContents
  contents.setZoomLevel(stepUIZoomLevel(contents.getZoomLevel(), direction))
  return true
}

export function createOrFocusCompanionHubWindow(
  nativeSettings: Pick<NativeSettingsProjection, 'getUI' | 'onUIChanged'>,
  requestedSection?: unknown
): BrowserWindow {
  const section: CompanionHubSection = normalizeCompanionHubSection(requestedSection)
  const existing = getCompanionHubWindow()
  if (existing) {
    if (existing.webContents.isCrashed()) {
      existing.webContents.reload()
    } else {
      existing.webContents.send('companionHub:navigateSection', section)
    }
    if (existing.isMinimized()) {
      existing.restore()
    }
    if (!isBackgroundLaunch()) {
      existing.focus()
    }
    return existing
  }

  const wslArguments = wslHostsWindowArguments()
  const isMac = process.platform === 'darwin'
  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 820,
    minHeight: 560,
    title: translateMain('native.dialog.companionTitle', 'Orca Companion'),
    show: false,
    autoHideMenuBar: true,
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 16, y: 14 }
        }
      : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0b0d' : '#f8f9fb',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      webviewTag: false,
      ...(wslArguments.length > 0 ? { additionalArguments: wslArguments } : {})
    }
  })

  companionWindow = window
  installPrivilegedWindowNavigationPolicy(window.webContents)
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false)
  )
  window.webContents.session.setPermissionCheckHandler(() => false)
  window.webContents.on('dom-ready', () => {
    if (!window.isDestroyed()) {
      window.webContents.setZoomLevel(nativeSettings.getUI().uiZoomLevel ?? 0)
    }
  })

  let lastZoom = nativeSettings.getUI().uiZoomLevel ?? 0
  const offUIChanged = nativeSettings.onUIChanged((ui) => {
    const level = ui.uiZoomLevel ?? 0
    if (level !== lastZoom && !window.isDestroyed()) {
      lastZoom = level
      window.webContents.setZoomLevel(level)
    }
  })

  window.once('ready-to-show', () => showWindowWithoutStealingFocus(window))
  window.on('page-title-updated', (event) => event.preventDefault())

  const updateTitle = (): void => {
    if (!window.isDestroyed()) {
      window.setTitle(translateMain('native.dialog.companionTitle', 'Orca Companion'))
    }
  }
  mainI18n.on('languageChanged', updateTitle)

  window.on('closed', () => {
    mainI18n.off('languageChanged', updateTitle)
    offUIChanged()
    if (companionWindow === window) {
      companionWindow = null
      sendToTrustedUIRenderer('companionHub:windowClosed', null)
    }
  })

  const query = { app: 'companion', section }
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    const url = new URL(process.env.ELECTRON_RENDERER_URL)
    url.searchParams.set('app', 'companion')
    url.searchParams.set('section', section)
    void window.loadURL(url.toString())
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'), { query })
  }

  return window
}
