import type { CovesSortType } from '$lib/api/coves/sort'

export type SeenFeedSource = 'discover' | 'timeline' | 'community'

/**
 * The built-in feed generator record key a feed's items are reported under.
 * Discover hot has its own generator; every other source and sort shares the
 * plain `hot`, `new` and `top` generators.
 */
export function seenFeedRecordKey(
  source: SeenFeedSource,
  sort: CovesSortType,
): string {
  return source === 'discover' && sort === 'hot' ? 'discover-hot' : sort
}
