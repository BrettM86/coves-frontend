import { redirect } from '@sveltejs/kit'
import { XrpcError } from '$lib/api/coves/xrpc'
import { isBackendUnavailable } from '$lib/app/util/error'
import { log } from '$lib/app/util/log'
import { initialLoadSession } from '$lib/app/util/ssr'
import { coves } from '$lib/api/client.svelte'
import type { PageLoad } from './$types'

export const load = (async ({ url, fetch, parent }) => {
  const params = url.searchParams
  const q = params.get('q')?.trim() ?? ''
  const section = params.get('type')
  const type =
    section === 'comments' || section === 'communities' || section === 'people'
      ? section
      : 'posts'
  const requestedSort = params.get('sort')
  const contentSort =
    requestedSort === 'relevance' || requestedSort === 'top'
      ? requestedSort
      : 'new'
  const communitySort = requestedSort === 'popular' ? 'popular' : 'relevance'
  const sort =
    type === 'communities'
      ? communitySort
      : type === 'people'
        ? 'relevance'
        : contentSort
  const empty = {
    q,
    type,
    sort,
    results: [] as never[],
    cursor: undefined,
  } as const
  if (!q) return empty
  // Lexicon maxLength counts UTF-8 bytes, unlike the browser's maxlength.
  if (new TextEncoder().encode(q).length > 500)
    return { ...empty, error: 'query-too-long' } as const

  const client = coves({
    func: fetch,
    initialSession: await initialLoadSession(parent),
  })
  const options = { q, cursor: params.get('cursor') || undefined }
  try {
    switch (type) {
      case 'communities': {
        const { communities, cursor, total } = await client.searchCommunities({
          ...options,
          sort: communitySort,
        })
        return {
          q,
          type,
          sort,
          results: communities,
          cursor:
            cursor !== undefined && total !== undefined && cursor < total
              ? String(cursor)
              : undefined,
        } as const
      }
      case 'people': {
        const { actors, cursor } = await client.searchActors(options)
        return { q, type, sort, results: actors, cursor } as const
      }
      case 'comments': {
        const { comments, cursor } = await client.searchComments({
          ...options,
          sort: contentSort,
        })
        return { q, type, sort, results: comments, cursor } as const
      }
      case 'posts': {
        const { feed, cursor } = await client.searchPosts({
          ...options,
          sort: contentSort,
        })
        return { q, type, sort, results: feed, cursor } as const
      }
    }
  } catch (error) {
    if (!(error instanceof XrpcError)) throw error
    const { status, errorName } = error
    // Some search endpoints return InvalidRequest for malformed cursors.
    if (
      options.cursor &&
      status === 400 &&
      (errorName === 'InvalidCursor' || errorName === 'InvalidRequest')
    ) {
      const firstPage = new URLSearchParams(params)
      firstPage.delete('cursor')
      redirect(307, '/search?' + firstPage)
    }
    if (status === 400) return { ...empty, error: 'invalid-query' } as const

    // Let the shared error hooks handle outages and Retry-After. Never pass
    // through an upstream message or arbitrary error name containing the query.
    if (status === 429 || isBackendUnavailable(error)) {
      throw new XrpcError(
        status,
        status === 429 ? 'RateLimitExceeded' : 'BackendUnavailable',
        'Search unavailable',
        error.retryAfterSeconds,
      )
    }
    log.error('[Search] request failed', undefined, { type, status })
    return { ...empty, error: 'request-failed' } as const
  }
}) satisfies PageLoad
