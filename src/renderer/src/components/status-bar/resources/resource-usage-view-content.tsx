import React from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Activity, Terminal } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { ResourcePtyPanel } from './pty/ResourcePtyPanel'
import type { useResourceUsageStatusController } from './use-resource-usage-status-controller'
import {
  renderDaemonUnreachableBanner,
  renderResourceUsagePopoverHeader,
  renderResourceUsageSummary,
  renderSessionsOnlyErrorBanner
} from './popover/resource-usage-popover-summary'
import {
  renderResourceUsagePopoverBody,
  renderResourceUsagePopoverFooter
} from './popover/resource-usage-popover-body'
import { WorkspaceSpaceCompactPanel } from '../workspace-storage/WorkspaceSpaceCompactPanel'

// Fork: Resource Manager content shared by the status-bar popover and the right-sidebar Resources panel (FORK.md §19).
export function ResourceUsageViewContent({
  controller
}: {
  controller: ReturnType<typeof useResourceUsageStatusController>
}): React.JSX.Element {
  const t = useTranslate()
  const {
    sortOption,
    setSortOption,
    collapsedRepos,
    collapsedWorktrees,
    appCollapsed,
    setAppCollapsed,
    activeWorktreeId,
    setPopoverBodyNode,
    daemonActions,
    resourceSnapshot,
    runtimeHostNotices,
    unifiedRepos,
    orphanCount,
    memoryMetricCopy,
    ownerSplit,
    commitToneClass,
    commitBadgeLabel,
    daemonUnreachable,
    sessionsOnlyError,
    toggleRepo,
    toggleWorktree,
    navigateToWorktree,
    navigateToTab,
    openChat,
    sharedAgentUsage,
    deleteWorktree,
    handleOpenWorkspaceCleanup,
    handleKillSession,
    handleKillOrphans,
    openSpaceResults
  } = controller
  return (
    <>
      {renderResourceUsagePopoverHeader(
        {
          daemonActions,
          onRefresh:
            controller.selectedTab === 'ptys'
              ? () => void controller.localPtyInventory.refreshSessions()
              : controller.refreshResources
        },
        t
      )}
      <Tabs
        value={controller.selectedTab}
        onValueChange={controller.setSelectedTab}
        className="min-h-0 flex-1"
      >
        <div className="shrink-0 px-3 pt-1 pb-1">
          <TabsList variant="line" size="sm">
            <TabsTrigger value="resources">
              <Activity aria-hidden="true" className="size-3" />
              {t('resourceManager.resources', 'Resources')}
            </TabsTrigger>
            <TabsTrigger value="ptys">
              <Terminal aria-hidden="true" className="size-3" />
              {t('resourceManager.ptys', 'PTYs')}
              {controller.localPtyInventory.observedAt !== null && (
                <Badge variant="secondary">
                  {controller.localPtyInventory.sessionInventory.count}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent
          value="resources"
          className="flex min-h-0 flex-col data-[state=inactive]:hidden"
        >
          {controller.actionError && (
            <p role="alert" className="px-3 py-2 text-xs text-destructive">
              {controller.actionError}
            </p>
          )}
          {daemonUnreachable && renderDaemonUnreachableBanner({ daemonActions }, t)}
          {!daemonUnreachable && sessionsOnlyError && renderSessionsOnlyErrorBanner(t)}
          {ownerSplit && (
            <div className="min-h-0 max-h-[40%] overflow-y-auto scrollbar-sleek">
              {renderResourceUsageSummary(
                {
                  ownerSplit,
                  commitBadgeLabel,
                  commitToneClass,
                  orphanCount
                },
                t
              )}
            </div>
          )}
          {renderResourceUsagePopoverBody(
            {
              setPopoverBodyNode,
              unifiedRepos,
              resourceSnapshot,
              sortOption,
              setSortOption,
              memoryMetricCopy,
              collapsedRepos,
              toggleRepo,
              collapsedWorktrees,
              activeWorktreeId,
              toggleWorktree,
              navigateToWorktree,
              navigateToTab,
              openChat,
              sharedAgentUsage,
              deleteWorktree,
              handleKillSession,
              appCollapsed,
              setAppCollapsed,
              daemonUnreachable,
              runtimeHostNotices
            },
            t
          )}
          {renderResourceUsagePopoverFooter(
            {
              handleOpenWorkspaceCleanup,
              orphanCount,
              handleKillOrphans
            },
            t
          )}
          <WorkspaceSpaceCompactPanel onOpenFullPage={openSpaceResults} />
        </TabsContent>
        <TabsContent value="ptys" className="min-h-0 data-[state=inactive]:hidden">
          <ResourcePtyPanel
            active={controller.ptyViewActive}
            inventory={controller.localPtyInventory}
            actions={controller.ptyActions}
            bindings={controller.resourceSessionBindings}
            worktrees={controller.allWorktrees}
            repos={controller.repos}
            projectGroups={controller.projectGroups}
            runtimePaneTitlesByTabId={controller.runtimePaneTitlesByTabId}
            onNavigate={navigateToTab}
          />
        </TabsContent>
      </Tabs>
    </>
  )
}
