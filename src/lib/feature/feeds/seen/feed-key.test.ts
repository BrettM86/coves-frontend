import { describe, expect, it } from 'vitest'
import type { CovesSortType } from '$lib/api/coves/sort'
import { seenFeedRecordKey, type SeenFeedSource } from './feed-key'

describe('seenFeedRecordKey', () => {
  it.each<[SeenFeedSource, CovesSortType, string]>([
    ['discover', 'hot', 'discover-hot'],
    ['discover', 'new', 'new'],
    ['discover', 'top', 'top'],
    ['timeline', 'hot', 'hot'],
    ['timeline', 'new', 'new'],
    ['timeline', 'top', 'top'],
    ['community', 'hot', 'hot'],
    ['community', 'new', 'new'],
    ['community', 'top', 'top'],
  ])(
    'maps %s sorted by %s to the %s feed generator',
    (source, sort, expected) => {
      expect(seenFeedRecordKey(source, sort)).toBe(expected)
    },
  )
})
