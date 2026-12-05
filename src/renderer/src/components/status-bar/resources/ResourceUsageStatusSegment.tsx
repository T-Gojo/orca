import React from 'react'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { DaemonActionDialog } from '../../shared/useDaemonActions'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from '../composition/status-bar-context-menu-policy'
import { useResourceUsageStatusController } from './use-resource-usage-status-controller'
import { renderResourceUsageStatusTrigger } from './popover/resource-usage-status-trigger'
import { renderResourceUsageKillDialog } from './popover/resource-usage-kill-dialog'
import { ResourceUsageViewContent } from './resource-usage-view-content'

export function ResourceUsageStatusSegment(): React.JSX.Element {
  const t = useTranslate()
  const controller = useResourceUsageStatusController()
  const {
    open,
    setOpen,
    killConfirm,
    setKillConfirm,
    killing,
    daemonActions,
    spaceScanReady,
    recordFeatureInteraction,
    orphanCount,
    triggerSessionCount,
    commitToneClass,
    daemonUnreachable,
    resourceManagerTooltipLines,
    resourceManagerAriaLabel,
    takeChatOpenedClose,
    runKillConfirmed
  } = controller

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          takeChatOpenedClose()
          recordFeatureInteraction('resource-manager')
        }
        setOpen(nextOpen)
      }}
    >
      {renderResourceUsageStatusTrigger(
        {
          daemonUnreachable,
          resourceManagerAriaLabel,
          spaceScanReady,
          commitToneClass,
          triggerSessionCount,
          orphanCount,
          resourceManagerTooltipLines
        },
        t
      )}

      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
        className="flex h-[min(40rem,var(--radix-popover-content-available-height))] w-[26rem] max-w-[calc(100vw-2rem)] flex-col"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          if (takeChatOpenedClose()) {
            event.preventDefault()
          }
        }}
        // Why: activating a tab focuses xterm's DOM node; Radix would read that as focus-outside and close. Outside-click and Escape still close.
        onFocusOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (killConfirm) {
            event.preventDefault()
          }
        }}
      >
        {/* Fork: shared with the right-sidebar Resources panel (FORK.md §19). */}
        <ResourceUsageViewContent controller={controller} />
      </PopoverContent>
      {/* Why: hoisted to a sibling of PopoverContent — nested, the Dialog unmounts with the popover mid-interaction and the kill-confirm flow disappears. */}
      {renderResourceUsageKillDialog(
        {
          killConfirm,
          setKillConfirm,
          killing,
          runKillConfirmed
        },
        t
      )}
      <DaemonActionDialog api={daemonActions} />
    </Popover>
  )
}
