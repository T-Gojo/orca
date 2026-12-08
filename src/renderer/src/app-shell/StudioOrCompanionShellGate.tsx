import React, { Suspense } from 'react'
import { Sparkles } from 'lucide-react'
import { parseCompanionHubRouteFromSearch } from '../../../shared/ui-chrome/companion-route'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { AgentSessionContinuationDialog } from '@/components/agent-session-continuation/AgentSessionContinuationDialog'
import { StudioCliCommandModal } from '@/components/studio/StudioCliCommandModal'
import { StudioWorkspaceShell } from '@/components/studio/StudioWorkspaceShell'
import {
  closeStudioContinuationDialog,
  updateStudioUiState,
  useStudioUiSelector
} from '@/components/studio/studio-ui-store'
import { useTranslate } from '@/i18n/use-translate'

// Fork: routes between Antigravity Studio (default), detached Orca Companion (?app=companion), and Classic Workbench.

const CompanionHubShell = lazy(() =>
  import('../components/companion-hub/CompanionHubShell').then((m) => ({
    default: m.CompanionHubShell
  }))
)

export function StudioOrCompanionShellGate(props: {
  workbenchNode: React.ReactNode
  pageNode: React.ReactNode
  classicWorkbenchShell: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const shellMode = useStudioUiSelector((s) => s.shellMode)
  const continuationRequest = useStudioUiSelector((s) => s.continuationRequest)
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

  if (shellMode === 'studio') {
    return (
      <>
        <StudioWorkspaceShell workbenchSlot={props.workbenchNode} pageSlot={props.pageNode} />
        <StudioCliCommandModal />
        <AgentSessionContinuationDialog
          open={continuationRequest !== null}
          request={continuationRequest}
          onOpenChange={(open) => {
            if (!open) {
              closeStudioContinuationDialog()
            }
          }}
          onStarted={() => closeStudioContinuationDialog()}
        />
      </>
    )
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden">
      {props.classicWorkbenchShell}
      <StudioCliCommandModal />
      <button
        type="button"
        onClick={() => updateStudioUiState({ shellMode: 'studio' })}
        className="fixed end-3 bottom-8 z-30 flex items-center gap-1.5 rounded-full border border-studio-card-border bg-studio-card px-3 py-1.5 text-xs font-medium text-foreground shadow-floating transition-colors hover:bg-accent"
      >
        <Sparkles className="size-3.5 text-studio-send-accent" />
        <span>{t('studio.returnToStudio', 'Studio UI')}</span>
      </button>
    </div>
  )
}
