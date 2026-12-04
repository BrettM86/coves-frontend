import { coves } from '$lib/api/client.svelte'
import { feed } from '$lib/feature/feeds/feed.svelte.js'

export async function load({ fetch, parent, url }) {
  const { query, sort } = await parent()
  const pageCursor = url.searchParams.get('cursor') ?? undefined

  const limit = 40

  const feedInstance = feed('/explore/communities', async (params) => {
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
  })

  const feedData = await feedInstance.load({
    query,
    sort,
    cursor: pageCursor,
  })

  return {
    communities: feedData?.communities ?? [],
    error: feedInstance.error,
    sort,
    query,
    // The cursor this page was loaded with; set on every page after the first.
    pageCursor,
    // The cursor for the next page, if there is one.
    cursor: feedData?.cursor,
  }
}
