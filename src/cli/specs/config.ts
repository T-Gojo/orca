import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'

/** Fork: `orca config` — read and update host-owned Orca settings from the CLI (FORK.md §17). */
export const CONFIG_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['config', 'get'],
    summary: 'Read a host setting value',
    usage: 'orca config get <key> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'key'],
    positionalArgs: ['key'],
    notes: [
      'Supported keys: antigravity.delegationMode, antigravity.headlessAccount, antigravity.headlessMaxParallel.'
    ],
    examples: [
      'orca config get antigravity.delegationMode',
      'orca config get antigravity.headlessAccount --json'
    ]
  },
  {
    path: ['config', 'set'],
    summary: 'Update a host setting value',
    usage: 'orca config set <key> <value> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'key', 'value'],
    positionalArgs: ['key', 'value'],
    notes: [
      'antigravity.delegationMode: orca (default, a visible agy terminal per worker) or headless (agy -p).',
      'antigravity.headlessAccount: system (plain ~/.gemini agy login) or a saved vault account id/email.',
      'antigravity.headlessMaxParallel: integer between 1 and 16 (default 2).'
    ],
    examples: [
      'orca config set antigravity.delegationMode headless',
      'orca config set antigravity.delegationMode orca',
      'orca config set antigravity.headlessAccount system',
      'orca config set antigravity.headlessMaxParallel 2'
    ]
  },
  {
    path: ['config', 'list'],
    summary: 'List configurable host settings and their current values',
    usage: 'orca config list [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    examples: ['orca config list', 'orca config list --json']
  }
]
