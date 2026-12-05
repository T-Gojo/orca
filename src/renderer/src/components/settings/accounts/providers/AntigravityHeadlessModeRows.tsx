import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { AntigravityAccountState } from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import { SettingsRow, SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
import { useHostSetting, useSettingsHostLabel } from '../../host-scope/use-host-setting'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'

const MAX_PARALLEL_OPTIONS = [1, 2, 3, 4, 6, 8] as const

/** Fork: Settings UI controls for Antigravity headless-only mode (FORK.md §17). */
export function AntigravityHeadlessModeRows({
  owner,
  state
}: {
  owner: RuntimeClientTarget
  state: AntigravityAccountState | null
}): React.JSX.Element {
  const t = useTranslate()
  const localSettings = useAppStore((store) => store.settings) ?? {}
  const updateLocalSettings = useAppStore((store) => store.updateSettings)
  const hostLabel = useSettingsHostLabel(owner)

  const modeSetting = useHostSetting({
    owner,
    settingKey: 'antigravityDelegationMode',
    localSettings,
    updateLocalSettings,
    updateFailedMessage: t(
      'accounts.antigravity.headlessModeUpdateFailed',
      'Could not update Antigravity mode on {{host}}.',
      { host: hostLabel }
    )
  })
  const accountSetting = useHostSetting({
    owner,
    settingKey: 'antigravityHeadlessAccount',
    localSettings,
    updateLocalSettings,
    updateFailedMessage: t(
      'accounts.antigravity.headlessAccountUpdateFailed',
      'Could not update Antigravity pinned account on {{host}}.',
      { host: hostLabel }
    )
  })
  const parallelSetting = useHostSetting({
    owner,
    settingKey: 'antigravityHeadlessMaxParallel',
    localSettings,
    updateLocalSettings,
    updateFailedMessage: t(
      'accounts.antigravity.headlessMaxParallelUpdateFailed',
      'Could not update Antigravity concurrency cap on {{host}}.',
      { host: hostLabel }
    )
  })

  const isHeadless =
    modeSetting.setting.state === 'ready' ? modeSetting.setting.value === 'headless' : false
  const pinnedAccount =
    accountSetting.setting.state === 'ready' ? accountSetting.setting.value : 'system'
  const maxParallel = parallelSetting.setting.state === 'ready' ? parallelSetting.setting.value : 2

  const savedAccounts = state?.accounts ?? []
  const pinnedIsKnown =
    pinnedAccount === 'system' ||
    savedAccounts.some(
      (account) =>
        account.id === pinnedAccount || account.email?.toLowerCase() === pinnedAccount.toLowerCase()
    )

  return (
    <>
      <SettingsSwitchRow
        label={t('accounts.antigravity.headlessMode', 'Headless-only mode (agy -p)')}
        description={
          modeSetting.setting.state === 'unsupported'
            ? t(
                'accounts.antigravity.headlessModeUnsupported',
                'Update Orca on {{host}} to configure Antigravity headless mode.',
                { host: hostLabel }
              )
            : t(
                'accounts.antigravity.headlessModeDescription',
                'Off by default: each Antigravity worker gets its own visible agy terminal. Turn on to run workers as unmodified agy -p calls on one pinned account (no live output until each finishes), for small tasks.'
              )
        }
        checked={isHeadless}
        disabled={modeSetting.setting.state !== 'ready'}
        onChange={() => void modeSetting.update(isHeadless ? 'orca' : 'headless')}
      />
      {isHeadless ? (
        <>
          <SettingsRow
            label={t('accounts.antigravity.headlessAccount', 'Pinned headless account')}
            description={t(
              'accounts.antigravity.headlessAccountDescription',
              'Only this account is used for headless agy -p runs and quota probes. System uses plain agy in ~/.gemini.'
            )}
            control={
              <Select
                value={pinnedAccount}
                disabled={accountSetting.setting.state !== 'ready'}
                onValueChange={(next) => void accountSetting.update(next)}
              >
                <SelectTrigger className="h-7 w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="system">
                    {t('accounts.antigravity.headlessAccountSystem', 'System (~/.gemini)')}
                  </SelectItem>
                  {savedAccounts.map((account) => (
                    <SelectItem key={account.id} value={account.id}>
                      {account.email ?? account.id}
                    </SelectItem>
                  ))}
                  {!pinnedIsKnown ? (
                    <SelectItem value={pinnedAccount}>{pinnedAccount}</SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            }
          />
          <SettingsRow
            label={t('accounts.antigravity.headlessMaxParallel', 'Max parallel headless runs')}
            description={t(
              'accounts.antigravity.headlessMaxParallelDescription',
              'Maximum concurrent agy -p processes allowed on the pinned account.'
            )}
            control={
              <Select
                value={String(maxParallel)}
                disabled={parallelSetting.setting.state !== 'ready'}
                onValueChange={(next) => void parallelSetting.update(Number.parseInt(next, 10))}
              >
                <SelectTrigger className="h-7 w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MAX_PARALLEL_OPTIONS.map((count) => (
                    <SelectItem key={count} value={String(count)}>
                      {count}
                    </SelectItem>
                  ))}
                  {!MAX_PARALLEL_OPTIONS.some((count) => count === maxParallel) ? (
                    <SelectItem value={String(maxParallel)}>{maxParallel}</SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            }
          />
        </>
      ) : null}
    </>
  )
}
