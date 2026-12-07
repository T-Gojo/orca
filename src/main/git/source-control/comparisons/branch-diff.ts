import type { GitDiffResult } from '../../../../shared/git/diff/git-diff-compare-types'
import { stableInFlightKey } from '../../../../shared/concurrency/in-flight-promise-dedupe'
import type { GitRuntimeOptions } from '../../command-runner/git-runtime-options'
import { gitRuntimeOptionsKey } from '../git-runtime-options-cache-key'
import { gitDiffReadDedupe } from '../git-read-cache-invalidation'
import { buildDiffResult } from '../diffs/diff-result'
import { blobConversion, readGitBlobAtOidPath } from '../diffs/git-blob-read'
import {
  getCachedImmutableOidDiff,
  isImmutableCommitOid,
  setCachedImmutableOidDiff
} from './immutable-oid-diff-cache'

export async function getBranchDiff(
  worktreePath: string,
  args: {
    headOid: string
    mergeBase: string
    filePath: string
    oldPath?: string
  },
  options: GitRuntimeOptions = {}
): Promise<GitDiffResult> {
  const key = stableInFlightKey([
    'branchDiff',
    worktreePath,
    args.headOid,
    args.mergeBase,
    args.filePath,
    args.oldPath ?? null,
    ...gitRuntimeOptionsKey(options)
  ])
  const cacheable = isImmutableCommitOid(args.headOid) && isImmutableCommitOid(args.mergeBase)
  if (cacheable) {
    const cached = getCachedImmutableOidDiff(key)
    if (cached) {
      return cached
    }
  }
  return gitDiffReadDedupe.run(key, () =>
    loadBranchDiff(worktreePath, args, options, cacheable ? key : null)
  )
}

async function loadBranchDiff(
  worktreePath: string,
  args: {
    headOid: string
    mergeBase: string
    filePath: string
    oldPath?: string
  },
  options: GitRuntimeOptions,
  cacheKey: string | null
): Promise<GitDiffResult> {
  try {
    const leftPath = args.oldPath ?? args.filePath
    const conversion = blobConversion(worktreePath, args.filePath, options)
    const leftConversion =
      leftPath === args.filePath ? conversion : blobConversion(worktreePath, leftPath, options)
    // Read independent blobs concurrently to avoid doubling diff latency.
    const [leftBlob, rightBlob] = await Promise.all([
      readGitBlobAtOidPath(worktreePath, args.mergeBase, leftPath, options, leftConversion),
      readGitBlobAtOidPath(worktreePath, args.headOid, args.filePath, options, conversion)
    ])

    const result = buildDiffResult(
      leftBlob.content,
      rightBlob.content,
      leftBlob.isBinary,
      rightBlob.isBinary,
      args.filePath,
      leftBlob.tooLarge === true || rightBlob.tooLarge === true
    )
    if (cacheKey && !leftBlob.failed && !rightBlob.failed) {
      setCachedImmutableOidDiff(cacheKey, result)
    }
    return result
  } catch {
    return {
      kind: 'text',
      originalContent: '',
      modifiedContent: '',
      originalIsBinary: false,
      modifiedIsBinary: false
    }
  }
}
