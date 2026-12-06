import { useEffect } from 'react'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'

// Fork (FORK.md §24): while another machine owns a shared terminal's size, show its grid shrunk to fit this pane
// instead of a "Sized for another window" prompt. A click or typing here takes the size back.

type ScalablePane = Pick<ManagedPane, 'container' | 'terminal'> & { xtermContainer?: HTMLElement }

/** The factor that fits a natural `content` box into `box`, never enlarging past 1. */
export function heldViewportScale(
  box: { width: number; height: number },
  content: { width: number; height: number }
): number {
  if (box.width <= 0 || box.height <= 0 || content.width <= 0 || content.height <= 0) {
    return 1
  }
  return Math.min(1, box.width / content.width, box.height / content.height)
}

function applyScale(pane: ScalablePane): void {
  const element = pane.terminal.element
  const box = pane.xtermContainer ?? element?.parentElement
  const screen = element?.querySelector<HTMLElement>('.xterm-screen')
  if (!element || !box || !screen) {
    return
  }
  // offset* sizes ignore transforms, so remeasuring never feeds back on the scale it set.
  const scale = heldViewportScale(
    { width: box.clientWidth, height: box.clientHeight },
    { width: screen.offsetWidth, height: screen.offsetHeight }
  )
  element.style.transformOrigin = 'top left'
  element.style.transform = scale < 1 ? `scale(${scale})` : ''
}

function clearScale(pane: ScalablePane): void {
  const element = pane.terminal.element
  if (element) {
    element.style.transform = ''
    element.style.transformOrigin = ''
  }
}

export function HeldPaneViewportScale({
  pane,
  ownerGrid
}: {
  pane: ScalablePane
  ownerGrid: { cols: number; rows: number }
}): null {
  const { cols, rows } = ownerGrid
  useEffect(() => {
    const rescale = (): void => applyScale(pane)
    rescale()
    const observer = new ResizeObserver(rescale)
    observer.observe(pane.container)
    const screen = pane.terminal.element?.querySelector('.xterm-screen')
    if (screen) {
      observer.observe(screen)
    }
    return () => {
      observer.disconnect()
      clearScale(pane)
    }
  }, [pane, cols, rows])
  return null
}
