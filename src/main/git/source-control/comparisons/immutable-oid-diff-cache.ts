import { BoundedMap } from '../../../../shared/collections/bounded-map'
import type { GitDiffResult } from '../../../../shared/git/diff/git-diff-compare-types'
import {
  MAX_SETTLED_DIFF_CACHE_RESULT_CHARACTERS,
  MAX_SETTLED_DIFF_CACHE_TOTAL_CHARACTERS
} from '../settled-diff-cache'

// Fork: bounded cache for immutable commit-OID diffs (branch-diff & commit-diff), avoiding repeat cat-file spawns.

const IMMUTABLE_HEX_OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i

type CachedOidDiff = {
  result: GitDiffResult
  characters: number
}

const immutableOidDiffCache = new BoundedMap<string, CachedOidDiff>({
  maxEntries: 64,
  maxBytes: MAX_SETTLED_DIFF_CACHE_TOTAL_CHARACTERS,
  maxEntryBytes: MAX_SETTLED_DIFF_CACHE_RESULT_CHARACTERS,
  sizeOf: (entry) => entry.characters
})

export function isImmutableCommitOid(oid: string | null | undefined): boolean {
  return typeof oid === 'string' && IMMUTABLE_HEX_OID.test(oid)
}

export function getCachedImmutableOidDiff(key: string): GitDiffResult | undefined {
  return immutableOidDiffCache.get(key)?.result
}

export function setCachedImmutableOidDiff(key: string, result: GitDiffResult): void {
  const characters = result.originalContent.length + result.modifiedContent.length
  immutableOidDiffCache.set(key, { result, characters })
}

export function clearImmutableOidDiffCache(): void {
  immutableOidDiffCache.clear()
}
