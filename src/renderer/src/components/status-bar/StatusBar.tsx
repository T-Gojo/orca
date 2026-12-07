import React from 'react'
import { parseCompanionHubRouteFromSearch } from '../../../../shared/ui-chrome/companion-route'
import { useStudioUiSelector } from '../studio/studio-ui-store'
import { StatusBarSurface, type StatusBarProps } from './StatusBarSurface'

export const StatusBar = React.memo(function StatusBar(
  props: StatusBarProps
): React.JSX.Element | null {
  const studioActive = useStudioUiSelector((s) => s.shellMode === 'studio')
  const companionRoute = parseCompanionHubRouteFromSearch(
    globalThis.location?.search ?? '',
    globalThis.location?.hash ?? ''
  )
  if (studioActive || companionRoute.active) {
    return null
  }
  return <StatusBarSurface {...props} />
})
