import { log } from '$lib/app/util/log'

export interface FeedGeneratorResolver {
  resolve(recordKey: string): Promise<string | undefined>
}

const DESCRIBE_FEED_GENERATOR_PATH =
  '/api/proxy/xrpc/social.coves.feed.describeFeedGenerator'

interface DescribeFeedGeneratorResponse {
  feeds?: Array<{ uri?: unknown }>
}

/** The record key of an at-uri: the segment after its last slash. */
function recordKeyOf(uri: string): string {
  return uri.slice(uri.lastIndexOf('/') + 1)
}

async function describeFeedGenerators(
  fetchFn: typeof fetch,
): Promise<Map<string, string>> {
  const response = await fetchFn(DESCRIBE_FEED_GENERATOR_PATH, {
    credentials: 'include',
  })
  if (!response.ok) {
    throw new Error(`describeFeedGenerator failed with ${response.status}`)
  }
  const body = (await response.json()) as DescribeFeedGeneratorResponse
  const byRecordKey = new Map<string, string>()
  for (const feed of body.feeds ?? []) {
    if (typeof feed.uri === 'string' && feed.uri.startsWith('at://')) {
      byRecordKey.set(recordKeyOf(feed.uri), feed.uri)
    }
  }
  return byRecordKey
}

/**
 * Resolves built-in feed generator record keys to the at-uris the server
 * describes, so no client builds them from a hardcoded DID. One describe
 * request is shared by every resolve; a failed one is forgotten so the next
 * resolve retries.
 */
export function createFeedGeneratorResolver(
  fetchFn: typeof fetch,
): FeedGeneratorResolver {
  let generators: Promise<Map<string, string>> | undefined

  return {
    async resolve(recordKey) {
      generators ??= describeFeedGenerators(fetchFn)
      const pending = generators
      let byRecordKey: Map<string, string>
      try {
        byRecordKey = await pending
      } catch (error) {
        if (generators === pending) generators = undefined
        log.warn('Feed generators could not be described', error)
        return undefined
      }
      const feedUri = byRecordKey.get(recordKey)
      if (!feedUri) {
        log.warn('Feed generator is not described', undefined, { recordKey })
      }
      return feedUri
    },
  }
}
