// Fork: detached Companion Hub application route & Studio shell mode contract.

export const COMPANION_HUB_SECTIONS = [
  'boards',
  'ecosystem',
  'bots',
  'vault',
  'space',
  'mobile'
] as const

export type CompanionHubSection = (typeof COMPANION_HUB_SECTIONS)[number]

export function isCompanionHubSection(value: unknown): value is CompanionHubSection {
  return (
    value === 'boards' ||
    value === 'ecosystem' ||
    value === 'bots' ||
    value === 'vault' ||
    value === 'space' ||
    value === 'mobile'
  )
}

export function normalizeCompanionHubSection(value: unknown): CompanionHubSection {
  return isCompanionHubSection(value) ? value : 'boards'
}

export function parseCompanionHubRouteFromSearch(
  search: string,
  hash = ''
): { active: boolean; section: CompanionHubSection } {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  if (params.get('app') === 'companion') {
    return {
      active: true,
      section: normalizeCompanionHubSection(params.get('section'))
    }
  }
  const cleanHash = hash.replace(/^#\/?/, '')
  if (cleanHash === 'companion' || cleanHash.startsWith('companion/')) {
    const seg = cleanHash.split('/')[1]
    return {
      active: true,
      section: normalizeCompanionHubSection(seg)
    }
  }
  return { active: false, section: 'boards' }
}

export function buildCompanionHubQuery(section: CompanionHubSection = 'boards'): string {
  return `?app=companion&section=${encodeURIComponent(section)}`
}
