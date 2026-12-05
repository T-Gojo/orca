import type { App } from 'electron'

// Fork: a user's own launch must reach a copy that an agent started hidden (ORCA_BACKGROUND_LAUNCH=1),
// or that copy holds the single-instance lock and every later launch exits with nothing on screen.

export type SecondInstanceLaunchData = { backgroundLaunch?: boolean }

export function secondInstanceLaunchData(
  env: Readonly<Record<string, string | undefined>> = process.env
): SecondInstanceLaunchData {
  return { backgroundLaunch: env.ORCA_BACKGROUND_LAUNCH === '1' }
}

/** True when this hidden process should become a normal desktop app for the launch that just arrived. */
export function shouldLeaveBackgroundLaunch(
  additionalData: unknown,
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  if (env.ORCA_BACKGROUND_LAUNCH !== '1' || env.ORCA_ORCAD_SIDECAR === '1') {
    return false
  }
  return !(
    typeof additionalData === 'object' &&
    additionalData !== null &&
    'backgroundLaunch' in additionalData &&
    additionalData.backgroundLaunch === true
  )
}

export function leaveBackgroundLaunch(
  app: Pick<App, 'setActivationPolicy'> & { dock?: { show?: () => Promise<void> } },
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform
): void {
  delete env.ORCA_BACKGROUND_LAUNCH
  if (platform !== 'darwin') {
    return
  }
  try {
    app.setActivationPolicy('regular')
    void app.dock?.show?.().catch(() => {})
  } catch {
    // The window still reveals; only the Dock tile may lag.
  }
}
