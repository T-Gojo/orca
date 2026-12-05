import React from 'react'
import { DaemonActionDialog } from '../../shared/useDaemonActions'
import { useTranslate } from '@/i18n/use-translate'
import { useResourceUsageStatusController } from '../../status-bar/resources/use-resource-usage-status-controller'
import { ResourceUsageViewContent } from '../../status-bar/resources/resource-usage-view-content'
import { renderResourceUsageKillDialog } from '../../status-bar/resources/popover/resource-usage-kill-dialog'

// Fork: the Resource Manager (RAM/CPU per project, workspace, chat and terminal, with stop controls)
// as a right-sidebar panel; it samples only while mounted (FORK.md §19).
export default function ResourcesSidebarPanel(): React.JSX.Element {
  const t = useTranslate()
  const controller = useResourceUsageStatusController({ alwaysOpen: true })
  const { killConfirm, setKillConfirm, killing, runKillConfirmed, daemonActions } = controller
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <ResourceUsageViewContent controller={controller} />
      {renderResourceUsageKillDialog({ killConfirm, setKillConfirm, killing, runKillConfirmed }, t)}
      <DaemonActionDialog api={daemonActions} />
    </div>
  )
}
