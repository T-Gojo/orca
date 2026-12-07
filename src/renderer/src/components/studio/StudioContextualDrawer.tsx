import React, { Suspense } from 'react'
import { X } from 'lucide-react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { updateStudioUiState, useStudioUiSelector } from './studio-ui-store'

// Fork: on-demand contextual Review (Git diffs) and Files drawers opened from the Studio Overview card.

const FileExplorer = lazy(() => import('../right-sidebar/file-explorer/panel/FileExplorer'))
const SourceControl = lazy(() => import('../right-sidebar/source-control/panel/SourceControl'))
const FolderWorkspaceSourceControl = lazy(
  () => import('../right-sidebar/folder-workspaces/FolderWorkspaceSourceControlPanel')
)

export function StudioContextualDrawer(): React.JSX.Element | null {
  const t = useTranslate()
  const activeDrawer = useStudioUiSelector((s) => s.activeDrawer)
  const isFolderWorkspace = useAppStore((s) => s.activeWorkspaceKey?.startsWith('folder:') ?? false)

  if (activeDrawer !== 'review' && activeDrawer !== 'files') {
    return null
  }

  const title =
    activeDrawer === 'review'
      ? t('studio.drawer.reviewTitle', 'Review Changes')
      : t('studio.drawer.filesTitle', 'Project Files')

  return (
    <section
      aria-label={title}
      className="flex h-full w-[340px] shrink-0 flex-col border-s border-studio-sidebar-border bg-studio-sidebar text-foreground"
    >
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-studio-sidebar-border px-3">
        <span className="text-xs font-medium text-foreground">{title}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t('studio.drawer.close', 'Close panel')}
          onClick={() => updateStudioUiState({ activeDrawer: 'none' })}
        >
          <X className="size-3.5 text-muted-foreground" />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Suspense fallback={null}>
          {activeDrawer === 'files' ? <FileExplorer /> : null}
          {activeDrawer === 'review' ? (
            isFolderWorkspace ? (
              <FolderWorkspaceSourceControl />
            ) : (
              <SourceControl />
            )
          ) : null}
        </Suspense>
      </div>
    </section>
  )
}
