import React, { Suspense, useEffect, useState } from 'react'
import { Archive, ArrowLeft, Bot, HardDrive, Kanban, Smartphone } from 'lucide-react'
import {
  normalizeCompanionHubSection,
  type CompanionHubSection
} from '../../../../shared/ui-chrome/companion-route'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { SidebarBotsSection } from '@/components/bots/SidebarBotsSection'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'

// Fork: detached Orca Companion application route & standalone window for Boards, Bots, Vault, Space & Mobile.

const TaskPage = lazy(() => import('../task-page/TaskPage'))
const AiVaultSidebarPanel = lazy(
  () => import('../right-sidebar/ai-vault/panel/AiVaultSidebarPanel')
)
const WorkspaceSpacePage = lazy(() => import('../workspace-space/WorkspaceSpacePage'))
const MobilePage = lazy(() => import('../mobile/MobilePage'))

export function CompanionHubShell(props: {
  initialSection: CompanionHubSection
}): React.JSX.Element {
  const t = useTranslate()
  const [section, setSection] = useState<CompanionHubSection>(props.initialSection)

  useEffect(() => {
    setSection(props.initialSection)
  }, [props.initialSection])

  useEffect(() => {
    return window.api?.companionHub?.onNavigateSection?.((next) => {
      setSection(normalizeCompanionHubSection(next))
    })
  }, [])

  const selectSection = (next: CompanionHubSection): void => {
    setSection(next)
    const url = new URL(window.location.href)
    if (url.searchParams.get('app') === 'companion') {
      url.searchParams.set('section', next)
      window.history.replaceState(null, '', url.toString())
    }
  }

  const returnToStudio = (): void => {
    if (window.api?.companionHub?.focusStudioWindow) {
      void window.api.companionHub.focusStudioWindow()
      return
    }
    const url = new URL(window.location.href)
    url.searchParams.delete('app')
    url.searchParams.delete('section')
    window.location.href = url.toString()
  }

  const isMacDesktop = getRendererAppPlatform() === 'darwin' && !isPairedWebClientWindow()
  const navItems: {
    id: CompanionHubSection
    label: string
    icon: React.ComponentType<{ className?: string }>
  }[] = [
    { id: 'boards', label: t('companion.nav.boards', 'Boards & Tasks'), icon: Kanban },
    { id: 'bots', label: t('companion.nav.bots', 'Bots & Rooms'), icon: Bot },
    { id: 'vault', label: t('companion.nav.vault', 'AI Vault'), icon: Archive },
    { id: 'space', label: t('companion.nav.space', 'Disk Space'), icon: HardDrive },
    { id: 'mobile', label: t('companion.nav.mobile', 'Mobile Pairing'), icon: Smartphone }
  ]

  return (
    <div className="flex flex-1 min-h-0 min-w-0 flex-row overflow-hidden bg-background text-foreground">
      <aside className="flex h-full w-56 shrink-0 select-none flex-col border-e border-border bg-studio-sidebar">
        <div
          className={cn(
            'studio-drag-region flex h-11 shrink-0 items-center justify-between px-3',
            isMacDesktop && 'ps-[78px]'
          )}
        >
          <span className="text-xs font-semibold text-foreground">
            {t('companion.title', 'Orca Companion')}
          </span>
        </div>

        <div className="px-2.5 pb-2">
          <button
            type="button"
            onClick={returnToStudio}
            className="flex w-full items-center gap-2 rounded-lg border border-studio-card-border bg-studio-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
          >
            <ArrowLeft className="size-3.5 text-muted-foreground" />
            <span>{t('companion.backToStudio', 'Focus Studio IDE')}</span>
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-0.5 px-2.5 py-1">
          {navItems.map((item) => {
            const Icon = item.icon
            const active = section === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSection(item.id)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors',
                  active
                    ? 'bg-studio-pill-active font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            )
          })}
        </nav>
      </aside>

      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
        <Suspense fallback={null}>
          {section === 'boards' ? <TaskPage /> : null}
          {section === 'bots' ? (
            <div className="scrollbar-sleek flex-1 overflow-y-auto p-6">
              <div className="mx-auto max-w-2xl">
                <h2 className="mb-3 text-base font-semibold text-foreground">
                  {t('companion.bots.heading', 'Bots & Group Rooms')}
                </h2>
                <SidebarBotsSection onOpenBot={() => {}} reorderable />
              </div>
            </div>
          ) : null}
          {section === 'vault' ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <AiVaultSidebarPanel focusSearch={false} onFocusSearchHandled={() => {}} />
            </div>
          ) : null}
          {section === 'space' ? <WorkspaceSpacePage /> : null}
          {section === 'mobile' ? <MobilePage /> : null}
        </Suspense>
      </main>
    </div>
  )
}
