import { redirect } from '@sveltejs/kit'
import { XrpcError } from '$lib/api/coves/xrpc'
import { coves } from '$lib/api/client.svelte'
import { feed } from '$lib/feature/feeds/feed.svelte.js'

export async function load({ fetch, parent, url }) {
  const { query, sort } = await parent()
  const pageCursor = url.searchParams.get('cursor') || undefined

  // Lexicon maxLength counts UTF-8 bytes.
  if (new TextEncoder().encode(query).length > 500) {
    return {
      communities: [],
      error: 'query-too-long' as const,
      sort,
      query,
      pageCursor,
      cursor: undefined,
    }
  }

  const limit = 40

  const feedInstance = feed('/explore/communities', async (params) => {
    try {
      if (!params.query) {
        return await coves({ func: fetch }).listCommunities({
          limit,
          sort: params.sort,
          cursor: params.cursor,
        })
      }
      const response = await coves({ func: fetch }).searchCommunities({
        q: params.query,
        limit,
        cursor: params.cursor,
      })
      // Search returns its next offset on every page, the last included, so a
      // next page exists only while that offset is below the match total.
      const hasMore =
        response.cursor !== undefined &&
        response.total !== undefined &&
        response.cursor < response.total
      return {
        communities: response.communities,
        cursor: hasMore ? String(response.cursor) : undefined,
      }
    } catch (error) {
      if (!(error instanceof XrpcError)) throw error
      const { status, errorName } = error
      // Feed logs whatever is thrown here, so a 400 is returned instead.
      if (status === 400) {
        const badCursor =
          params.cursor &&
          (errorName === 'InvalidCursor' || errorName === 'InvalidRequest')
        return { communities: [], rejected: badCursor ? 'cursor' : 'request' }
      }
      if (!params.query) throw error
      // The upstream name and message can contain the query.
      throw new XrpcError(
        status,
        status === 429 ? 'RateLimitExceeded' : 'SearchFailed',
        `Community search failed with status ${status}`,
        error.retryAfterSeconds,
        error.nsid,
      )
    }
  })

  const feedData = await feedInstance.load({
    query,
    sort,
    cursor: pageCursor,
  })

  if (feedData?.rejected === 'cursor') {
    const firstPage = new URL(url)
    firstPage.searchParams.delete('cursor')
    redirect(307, firstPage.pathname + firstPage.search)
  }
  const rejectedError = query ? 'invalid-query' : 'request-failed'

  return {
    communities: feedData?.communities ?? [],
    error: feedData?.rejected ? rejectedError : undefined,
    sort,
    query,
    // The cursor this page was loaded with; set on every page after the first.
    pageCursor,
    // The cursor for the next page, if there is one.
    cursor: feedData?.cursor,
  }
}
