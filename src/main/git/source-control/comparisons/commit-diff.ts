import type { GitDiffResult } from '../../../../shared/git/diff/git-diff-compare-types'
import { stableInFlightKey } from '../../../../shared/concurrency/in-flight-promise-dedupe'
import type { GitRuntimeOptions } from '../../command-runner/git-runtime-options'
import { gitRuntimeOptionsKey } from '../git-runtime-options-cache-key'
import { gitDiffReadDedupe } from '../git-read-cache-invalidation'
import { buildDiffResult } from '../diffs/diff-result'
import {
  blobConversion,
  readGitBlobAtOidPath,
  type GitBlobReadResult
} from '../diffs/git-blob-read'
import {
  getCachedImmutableOidDiff,
  isImmutableCommitOid,
  setCachedImmutableOidDiff
} from './immutable-oid-diff-cache'

export async function getCommitDiff(
  worktreePath: string,
  args: {
    commitOid: string
    parentOid?: string | null
    filePath: string
    oldPath?: string
  },
  options: GitRuntimeOptions = {}
): Promise<GitDiffResult> {
  const key = stableInFlightKey([
    'commitDiff',
    worktreePath,
    args.commitOid,
    args.parentOid ?? null,
    args.filePath,
    args.oldPath ?? null,
    ...gitRuntimeOptionsKey(options)
  ])
  const cacheable =
    isImmutableCommitOid(args.commitOid) &&
    (!args.parentOid || isImmutableCommitOid(args.parentOid))
  if (cacheable) {
    const cached = getCachedImmutableOidDiff(key)
    if (cached) {
      return cached
    }
  }
  return gitDiffReadDedupe.run(key, () =>
    loadCommitDiff(worktreePath, args, options, cacheable ? key : null)
  )
}

async function loadCommitDiff(
  worktreePath: string,
  args: {
    commitOid: string
    parentOid?: string | null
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
    // Read independent blobs concurrently; root commits have no parent blob.
    const [leftBlob, rightBlob] = await Promise.all([
      args.parentOid
        ? readGitBlobAtOidPath(worktreePath, args.parentOid, leftPath, options, leftConversion)
        : Promise.resolve<GitBlobReadResult>({ content: '', isBinary: false, exists: false }),
      readGitBlobAtOidPath(worktreePath, args.commitOid, args.filePath, options, conversion)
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
