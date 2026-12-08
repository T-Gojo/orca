import { useEffect, useMemo, useState } from 'react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { AgentSessionModelCatalogResult } from '../../../../shared/agent-session/agent-session-wire'
import {
  getStudioSeedModels,
  type StudioCliModelDiscoveryResult,
  type StudioDiscoveredCliModel
} from '../../../../shared/studio/studio-cli-models'
import { recordHostModelCatalogSnapshot } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { useAppStore } from '@/store/index'
import { isStructuredChatCli } from './studio-cli-launch'
import { useStudioUiSelector } from './studio-ui-store'

// Fork: pre-prompt model discovery hook combining 0ms seeds, structured modelCatalog RPC, and official CLI probing.

const rendererDiscoveryCache = new Map<string, StudioCliModelDiscoveryResult>()

function convertStructuredCatalogResult(
  agent: string,
  answer: AgentSessionModelCatalogResult
): StudioCliModelDiscoveryResult | null {
  if (answer.origin === 'unknown' || answer.models.length === 0) {
    return null
  }
  const models: StudioDiscoveredCliModel[] = answer.models.map((m) => ({
    id: m.id,
    label: m.label || m.id,
    isDefault: m.isDefault,
    ...(m.defaultEffort
      ? { defaultEffort: m.defaultEffort }
      : typeof m.declaredDefaultEffort === 'string'
        ? { defaultEffort: m.declaredDefaultEffort }
        : {}),
    ...(m.efforts.length > 0
      ? { efforts: m.efforts.map((e) => ({ value: e.value, label: e.label })) }
      : {})
  }))
  const def = models.find((m) => m.isDefault) ?? models[0] ?? null
  return {
    agent,
    models,
    defaultModelId: def?.id ?? null,
    defaultEffort: def?.defaultEffort ?? null
  }
}

async function executeCliModelDiscovery(args: {
  agent: TuiAgent
  worktreeId: string | null
  structured: boolean
  isCancelled: () => boolean
  setLoading: (next: boolean) => void
  setFetched: (next: { agent: TuiAgent; result: StudioCliModelDiscoveryResult }) => void
}): Promise<void> {
  await Promise.resolve()
  if (args.isCancelled()) {
    return
  }
  args.setLoading(true)
  try {
    if (window.api?.companionHub?.discoverCliModels) {
      void window.api.companionHub
        .discoverCliModels(args.agent)
        .then((fastRes) => {
          if (args.isCancelled() || fastRes.models.length === 0) {
            return
          }
          const existing = rendererDiscoveryCache.get(args.agent)
          if (!existing || existing.models.length < fastRes.models.length) {
            rendererDiscoveryCache.set(args.agent, fastRes)
            args.setFetched({ agent: args.agent, result: fastRes })
          }
        })
        .catch(() => {})
    }

    if (args.structured) {
      const target = { kind: 'local' as const }
      const answer = await callStructuredAgentSession<AgentSessionModelCatalogResult>(
        target,
        'agentSession.modelCatalog',
        {
          agent: args.agent,
          ...(args.worktreeId ? { worktree: args.worktreeId } : {}),
          waitForListing: true
        }
      ).catch(() => null)

      if (!args.isCancelled() && answer) {
        recordHostModelCatalogSnapshot(
          target,
          args.agent,
          args.worktreeId ? (toRuntimeWorktreeSelector(args.worktreeId) ?? null) : null,
          answer
        )
        const converted = convertStructuredCatalogResult(args.agent, answer)
        if (converted) {
          rendererDiscoveryCache.set(args.agent, converted)
          args.setFetched({ agent: args.agent, result: converted })
        }
      }
    }
  } finally {
    if (!args.isCancelled()) {
      args.setLoading(false)
    }
  }
}

export function useStudioCliModels(agent: TuiAgent, worktreeId: string | null) {
  const settings = useAppStore((s) => s.settings)
  const draftModel = useStudioUiSelector((s) => s.draftModelByAgent[agent])
  const draftEffort = useStudioUiSelector((s) => s.draftEffortByAgent[agent])

  const [fetched, setFetched] = useState<{
    agent: TuiAgent
    result: StudioCliModelDiscoveryResult
  } | null>(() => {
    const cached = rendererDiscoveryCache.get(agent)
    return cached ? { agent, result: cached } : null
  })
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    const structured = isStructuredChatCli(agent)
    void executeCliModelDiscovery({
      agent,
      worktreeId,
      structured,
      isCancelled: () => cancelled,
      setLoading,
      setFetched
    })
    return () => {
      cancelled = true
    }
  }, [agent, worktreeId])

  const liveResult =
    fetched?.agent === agent ? fetched.result : (rendererDiscoveryCache.get(agent) ?? null)

  const models = useMemo((): readonly StudioDiscoveredCliModel[] => {
    if (liveResult && liveResult.models.length > 0) {
      return liveResult.models
    }
    return getStudioSeedModels(agent)
  }, [agent, liveResult])

  const savedChatModel = settings?.nativeChatSessionOptions?.[agent]?.model
  const savedLaunchModel = settings?.agentLaunchChoices?.[agent]?.model

  const selectedModelId = useMemo((): string | null => {
    const candidates = [
      draftModel,
      savedChatModel,
      savedLaunchModel,
      liveResult?.defaultModelId,
      models.find((m) => m.isDefault)?.id,
      models[0]?.id
    ]
    for (const cand of candidates) {
      if (cand && (models.length === 0 || models.some((m) => m.id === cand))) {
        return cand
      }
    }
    return draftModel ?? models[0]?.id ?? null
  }, [draftModel, liveResult?.defaultModelId, models, savedChatModel, savedLaunchModel])

  const selectedModel = useMemo(
    () => models.find((m) => m.id === selectedModelId) ?? models[0] ?? null,
    [models, selectedModelId]
  )

  const selectedEffort = useMemo((): string | null => {
    const efforts = selectedModel?.efforts
    if (!efforts || efforts.length === 0) {
      return null
    }
    if (draftEffort && efforts.some((e) => e.value === draftEffort)) {
      return draftEffort
    }
    const def = selectedModel?.defaultEffort ?? liveResult?.defaultEffort
    if (def && efforts.some((e) => e.value === def)) {
      return def
    }
    return efforts.find((e) => e.value === 'high')?.value ?? efforts[0]?.value ?? null
  }, [draftEffort, liveResult?.defaultEffort, selectedModel])

  return {
    models,
    selectedModel,
    selectedModelId,
    selectedEffort,
    loading
  }
}
