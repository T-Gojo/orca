import { ChevronDown, ChevronRight, Folder, FolderGit2, Laptop } from 'lucide-react-native'
import { Fragment, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { HostCatalogEntry, HostProfile } from '../../host-catalog/host-profile'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useOpenMobileSession } from '../../session/use-open-mobile-session'
import { colors, radii, spacing } from '../../theme/mobile-theme'
import { themedStyleSheet } from '../../theme/themed-styles'
import { useMobileColorScheme } from '../../theme/use-mobile-color-scheme'
import type { ConnectionState } from '../../transport/connection/connection-state'
import type { HostWorktreeInfo } from '../../worktree/catalog/home-worktree-info'
import { homeListStyles } from '../home-list-styles'
import { MobileHomeSectionHeading } from '../MobileHomeSectionHeading'
import {
  buildStudioMobileHostProjects,
  isMobileWorktreeWaiting,
  isMobileWorktreeWorking
} from './mobile-fork-studio-projects'

// Fork: simplified Studio mobile overview showing per-machine filter chips & open projects (excluding mirrored remote repos).

export function MobileForkHostFilterBar(props: {
  hosts: readonly HostProfile[]
  hostStates: Record<string, ConnectionState>
  selectedHostId: string | null
  onSelect: (hostId: string | null) => void
}) {
  useMobileColorScheme()
  const t = useMobileTranslation()
  if (props.hosts.length <= 1) {
    return null
  }
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.filterRow}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: props.selectedHostId === null }}
        onPress={() => props.onSelect(null)}
        style={[styles.filterPill, props.selectedHostId === null && styles.filterPillActive]}
      >
        <Text
          style={[
            styles.filterPillText,
            props.selectedHostId === null && styles.filterPillTextActive
          ]}
        >
          {t('home.studio.allMachines', 'All')}
        </Text>
      </Pressable>
      {props.hosts.map((host) => {
        const selected = props.selectedHostId === host.id
        const connected = props.hostStates[host.id] === 'connected'
        return (
          <Pressable
            key={host.id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => props.onSelect(host.id)}
            style={[styles.filterPill, selected && styles.filterPillActive]}
          >
            <View
              style={[
                styles.statusDot,
                { backgroundColor: connected ? colors.statusGreen : colors.textMuted }
              ]}
            />
            <Text
              numberOfLines={1}
              style={[styles.filterPillText, selected && styles.filterPillTextActive]}
            >
              {host.name}
            </Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

export function MobileForkStudioProjectsSection(props: {
  hosts: readonly HostProfile[]
  hostCatalog: readonly HostCatalogEntry[]
  hostStates: Record<string, ConnectionState>
  worktreeInfo: Record<string, HostWorktreeInfo>
  hostFilter: string | null
  first?: boolean
  onOpenHost: (host: HostCatalogEntry) => void
}) {
  useMobileColorScheme()
  const t = useMobileTranslation()
  const openMobileSession = useOpenMobileSession()
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set())

  const hostGroups = useMemo(
    () =>
      buildStudioMobileHostProjects(
        props.hosts,
        props.hostStates,
        props.worktreeInfo,
        props.hostFilter
      ),
    [props.hosts, props.hostStates, props.worktreeInfo, props.hostFilter]
  )

  const catalogById = useMemo(
    () => new Map(props.hostCatalog.map((entry) => [entry.id, entry])),
    [props.hostCatalog]
  )

  if (hostGroups.length === 0) {
    return null
  }

  const toggleProject = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  return (
    <>
      {hostGroups.map((group, groupIndex) => {
        const catalogEntry = catalogById.get(group.host.id)
        return (
          <Fragment key={group.host.id}>
            <MobileHomeSectionHeading
              title={
                props.hosts.length > 1
                  ? t('home.studio.projectsOnHost', 'Projects · {{host}}', {
                      host: group.host.name
                    })
                  : t('home.studio.openProjects', 'Open Projects')
              }
              count={group.projects.length}
              aside={catalogEntry ? t('home.studio.browseHost', 'All') : undefined}
              onAsidePress={catalogEntry ? () => props.onOpenHost(catalogEntry) : undefined}
              first={Boolean(props.first) && groupIndex === 0}
            />
            <View style={homeListStyles.group}>
              {group.projects.length === 0 ? (
                <View style={styles.emptyRow}>
                  <Laptop size={16} color={colors.textMuted} />
                  <Text style={styles.emptyText}>
                    {group.connected
                      ? t('home.studio.noOpenProjects', 'No open projects on this machine yet')
                      : t('home.studio.connectingHost', 'Connecting to load open projects…')}
                  </Text>
                </View>
              ) : (
                group.projects.map((project, index) => {
                  const multi = project.worktrees.length > 1
                  const expanded = multi && expandedKeys.has(project.key)
                  const primary = project.worktrees[0]
                  const statusColor =
                    project.needsYouCount > 0
                      ? colors.statusAmber
                      : project.activeCount > 0
                        ? colors.statusGreen
                        : null
                  const subtitle =
                    project.needsYouCount > 0
                      ? t('home.studio.needsYouCount', '{{count}} waiting on you', {
                          count: project.needsYouCount
                        })
                      : project.activeCount > 0
                        ? t('home.studio.workingCount', '{{count}} running', {
                            count: project.activeCount
                          })
                        : multi
                          ? t('home.studio.workspacesCount', '{{count}} open workspaces', {
                              count: project.worktrees.length
                            })
                          : primary?.branch ||
                            t('home.studio.tapToChat', 'Tap to open conversation')

                  return (
                    <Fragment key={project.key}>
                      <Pressable
                        accessibilityRole="button"
                        style={({ pressed }) => [
                          homeListStyles.row,
                          pressed && homeListStyles.rowPressed
                        ]}
                        onPress={() => {
                          if (multi) {
                            toggleProject(project.key)
                            return
                          }
                          if (primary) {
                            openMobileSession({
                              hostId: group.host.id,
                              worktreeId: primary.worktreeId,
                              name: project.name,
                              standalone: true
                            })
                          }
                        }}
                      >
                        <View style={homeListStyles.tile}>
                          {primary?.branch ? (
                            <FolderGit2 size={17} strokeWidth={1.8} color={colors.textPrimary} />
                          ) : (
                            <Folder size={17} strokeWidth={1.8} color={colors.textPrimary} />
                          )}
                        </View>
                        <View style={homeListStyles.text}>
                          <Text style={homeListStyles.title} numberOfLines={1}>
                            {project.name}
                          </Text>
                          <View style={styles.subtitleRow}>
                            {statusColor ? (
                              <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
                            ) : null}
                            <Text style={homeListStyles.subtitle} numberOfLines={1}>
                              {subtitle}
                            </Text>
                          </View>
                        </View>
                        <View style={homeListStyles.trailing}>
                          {multi ? (
                            expanded ? (
                              <ChevronDown size={16} color={colors.textMuted} />
                            ) : (
                              <ChevronRight size={16} color={colors.textMuted} />
                            )
                          ) : (
                            <ChevronRight size={16} color={colors.textMuted} />
                          )}
                        </View>
                      </Pressable>

                      {expanded
                        ? project.worktrees.map((wt) => {
                            const wtLabel = wt.displayName || wt.branch || project.name
                            const wtWaiting = isMobileWorktreeWaiting(wt)
                            const wtWorking = isMobileWorktreeWorking(wt)
                            return (
                              <Pressable
                                key={wt.worktreeId}
                                accessibilityRole="button"
                                style={({ pressed }) => [
                                  styles.childRow,
                                  pressed && homeListStyles.rowPressed
                                ]}
                                onPress={() =>
                                  openMobileSession({
                                    hostId: group.host.id,
                                    worktreeId: wt.worktreeId,
                                    name: wtLabel,
                                    standalone: true
                                  })
                                }
                              >
                                <View
                                  style={[
                                    styles.statusDot,
                                    {
                                      backgroundColor: wtWaiting
                                        ? colors.statusAmber
                                        : wtWorking
                                          ? colors.statusGreen
                                          : colors.textMuted
                                    }
                                  ]}
                                />
                                <Text style={styles.childTitle} numberOfLines={1}>
                                  {wtLabel}
                                </Text>
                                <ChevronRight size={14} color={colors.textMuted} />
                              </Pressable>
                            )
                          })
                        : null}

                      {index < group.projects.length - 1 ? (
                        <View style={[homeListStyles.separator, homeListStyles.tileSeparator]} />
                      ) : null}
                    </Fragment>
                  )
                })
              )}
            </View>
          </Fragment>
        )
      })}
    </>
  )
}

const styles = themedStyleSheet(() => ({
  filterRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgPanel
  },
  filterPillActive: {
    backgroundColor: colors.textPrimary,
    borderColor: colors.textPrimary
  },
  filterPillText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
    maxWidth: 160
  },
  filterPillTextActive: {
    color: colors.bgBase
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md
  },
  emptyText: {
    fontSize: 13,
    color: colors.textMuted,
    flex: 1
  },
  childRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: 56,
    paddingRight: spacing.md,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  childTitle: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary
  }
}))
