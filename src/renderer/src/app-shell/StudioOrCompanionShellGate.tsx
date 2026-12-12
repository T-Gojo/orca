import React, { Suspense } from 'react'
import { parseCompanionHubRouteFromSearch } from '../../../shared/ui-chrome/companion-route'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { StudioCliCommandModal } from '@/components/studio/StudioCliCommandModal'
// Fork: keep the detached Companion separate from the Classic Workbench.

const CompanionHubShell = lazy(() =>
  import('../components/companion-hub/CompanionHubShell').then((m) => ({
    default: m.CompanionHubShell
  }))
)

export function StudioOrCompanionShellGate(props: {
  classicWorkbenchShell: React.ReactNode
}): React.JSX.Element {
  const companionRoute = parseCompanionHubRouteFromSearch(
    globalThis.location?.search ?? '',
    globalThis.location?.hash ?? ''
  )

  if (companionRoute.active) {
    return (
      <Suspense fallback={null}>
        <CompanionHubShell initialSection={companionRoute.section} />
      </Suspense>
    )
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden">
      {props.classicWorkbenchShell}
      <StudioCliCommandModal />
    </div>
  )
}
