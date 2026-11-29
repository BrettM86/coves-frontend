import { CovesClient } from '$lib/api/coves'
import type { CommunityView } from '$lib/api/coves/types'
import { normalizeInstanceUrl } from '$lib/app/state/instance/resolve'
import {
  upstreamInstanceUrl,
  upstreamSchemeAllowed,
} from '$lib/server/instance'
import { log } from '$lib/server/log'
import type { SiteStats } from '$lib/types/site-stats'

/**
 * Site-wide community totals, computed here once for every visitor.
 *
 * The AppView has no stats endpoint, so the totals are sums over
 * `community.list`. Each browser used to page that list itself — up to a
 * hundred full community records on every fresh page load, just to add up
 * four numbers — and it never got past the first page, because the AppView
 * caps `limit` at 100. This process now walks the list at most once per TTL
 * (once per retry backoff while the upstream fails) and hands browsers the
 * four numbers.
 */

/** Age after which the totals are refreshed in the background. */
export const SITE_STATS_TTL_MS = 15 * 60_000
/** How long a failed refresh waits before the next attempt. */
const RETRY_BACKOFF_MS = 30_000
/** Totals older than this many TTLs are dropped rather than served stale. */
const MAX_STALE_TTLS = 6
/** The AppView's own cap on `community.list`'s `limit`. */
const PAGE_SIZE = 100
/** Bounds the walk (and the numbers) at this many communities. */
const MAX_PAGES = 50
const REQUEST_TIMEOUT_MS = 10_000

type ListPage = (cursor: string | undefined) => Promise<{
  communities: readonly Pick<
    CommunityView,
    'subscriberCount' | 'memberCount' | 'postCount'
  >[]
  cursor?: string
}>

/** Sums every page `listPage` hands back, following cursors. */
export async function aggregateSiteStats(
  listPage: ListPage,
): Promise<SiteStats> {
  let communities = 0
  let subscribers = 0
  let members = 0
  let posts = 0
  let cursor: string | undefined
  let reachedEnd = false
  for (let page = 0; page < MAX_PAGES; page++) {
    const response = await listPage(cursor)
    for (const community of response.communities) {
      communities++
      subscribers += community.subscriberCount
      members += community.memberCount
      posts += community.postCount
    }
    if (!response.cursor || response.communities.length === 0) {
      reachedEnd = true
      break
    }
    cursor = response.cursor
  }
  if (!reachedEnd) {
    log.warn(
      `[site-stats] stopped at ${MAX_PAGES * PAGE_SIZE} communities; totals undercount`,
    )
  }
  return { communities, subscribers, members, posts }
}

/**
 * A stale-while-revalidate cache around `load` with one computation in flight
 * at a time.
 *
 * A caller waits on a computation only when there are no totals young enough
 * to serve: before the first one lands, or once they pass `MAX_STALE_TTLS`
 * TTLs. Otherwise an expired entry is served at once while a refresh runs in
 * the background: the walk can take over a minute (thousands of communities),
 * and no visitor should wait on it behind the sidebar's spinner.
 * Totals older than `MAX_STALE_TTLS` TTLs are dropped rather than served, so a
 * long upstream outage ends in an error, not ancient numbers. Any failure
 * holds the next attempt off for `RETRY_BACKOFF_MS`, and calls in that window
 * that have nothing to serve reject with the same error, so an upstream
 * outage costs one walk per backoff rather than one per request.
 */
export function createSiteStatsCache(
  load: () => Promise<SiteStats>,
  now: () => number = Date.now,
  ttlMs: number = SITE_STATS_TTL_MS,
): () => Promise<SiteStats> {
  const maxStaleMs = MAX_STALE_TTLS * ttlMs
  let cached: { stats: SiteStats; computedAt: number } | undefined
  let inflight: Promise<SiteStats> | undefined
  let retryAfter = 0
  let lastFailure: unknown

  const refresh = (): Promise<SiteStats> => {
    inflight ??= load()
      .then((stats) => {
        cached = { stats, computedAt: now() }
        retryAfter = 0
        lastFailure = undefined
        return stats
      })
      .catch((error: unknown) => {
        retryAfter = now() + RETRY_BACKOFF_MS
        lastFailure = error
        throw error
      })
      .finally(() => {
        inflight = undefined
      })
    return inflight
  }

  return () => {
    const t = now()
    const servable = cached && t < cached.computedAt + maxStaleMs
    if (cached && servable) {
      if (t >= cached.computedAt + ttlMs && t >= retryAfter && !inflight) {
        refresh().catch((error: unknown) => {
          log.warn(
            '[site-stats] refresh failed; serving the previous totals',
            undefined,
            error,
          )
        })
      }
      return Promise.resolve(cached.stats)
    }
    if (inflight) return inflight
    if (t < retryAfter) return Promise.reject(lastFailure)
    return refresh()
  }
}

async function loadFromUpstream(): Promise<SiteStats> {
  const baseUrl = normalizeInstanceUrl(upstreamInstanceUrl())
  if (!baseUrl) throw new Error('[site-stats] no upstream instance configured')
  if (import.meta.env.PROD && !upstreamSchemeAllowed(baseUrl)) {
    throw new Error('[site-stats] plaintext upstream not allowed')
  }
  // Anonymous on purpose: the totals are the same for everyone.
  const client = new CovesClient({
    baseUrl,
    fetchFn: (input, init) =>
      globalThis.fetch(input, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }),
  })
  return aggregateSiteStats((cursor) =>
    client.listCommunities({ limit: PAGE_SIZE, sort: 'new', cursor }),
  )
}

/** The current totals: cached, and refreshed in the background once older than the TTL. */
export const getSiteStats = createSiteStatsCache(loadFromUpstream)
