import { createPortal } from 'react-dom'
import { MobileDriverOverlay } from './MobileDriverOverlay'
import { HeldPaneViewportScale } from '../viewport/held-viewport-scale'
import { getDriverForPty } from '../../../lib/pane-manager/mobile-driver-state'
import { getFitOverrideForPty } from '../../../lib/pane-manager/terminal-fit/mobile-fit-overrides'
import { shouldShowMobileDriverOverlay } from './mobile-driver-overlay-visibility'
import { shouldChatTakeOverMobileSurface } from '../../native-chat/host-access/native-chat-send-eligibility'
import type { TerminalPaneController } from '../controller/use-terminal-pane-controller'

export function TerminalPaneMobileDriverPortals({
  controller
}: {
  controller: TerminalPaneController
}): React.JSX.Element {
  const {
    chatLeafId,
    effectiveChatViewMode,
    managedPanes,
    paneTransportsRef,
    restoreAllTerminalFits,
    restorePaneTerminalFit
  } = controller
  return (
    <>
      {managedPanes.map((pane) => {
        const ptyId = paneTransportsRef.current.get(pane.id)?.getPtyId()
        if (!ptyId) {
          return null
        }
        const driver = getDriverForPty(ptyId)
        const fitOverride = getFitOverrideForPty(ptyId)
        const fitMode = fitOverride?.mode ?? null
        const hasFitOverride = fitMode === 'mobile-fit'
        const paneSurface =
          effectiveChatViewMode && pane.leafId === chatLeafId ? 'chat' : 'terminal'
        if (!shouldShowMobileDriverOverlay(driver.kind, fitMode)) {
          // Only held terminal panes mount the scaler.
          if (fitMode !== 'remote-desktop-fit' || !fitOverride || paneSurface !== 'terminal') {
            return null
          }
          // Fork (FORK.md §24): fit the owner's grid into this pane instead of the "Fit here" chip.
          return createPortal(
            <HeldPaneViewportScale
              key={`remote-viewport-held-${pane.id}-${ptyId}`}
              pane={pane}
              ownerGrid={fitOverride}
            />,
            pane.container,
            `remote-viewport-held-${pane.id}`
          )
        }
        if (shouldChatTakeOverMobileSurface(paneSurface)) {
          return null
        }
        return createPortal(
          <MobileDriverOverlay
            key={`mobile-driver-${pane.id}-${ptyId}`}
            driver={driver}
            hasFitOverride={hasFitOverride}
            rootClassName="mobile-driver-banner"
            onAction={() => restorePaneTerminalFit(pane, ptyId)}
            onAllAction={() => restoreAllTerminalFits(pane, driver.kind === 'mobile')}
          />,
          pane.container,
          `mobile-driver-banner-${pane.id}`
        )
      })}
    </>
  )
}
