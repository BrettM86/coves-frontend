import { afterEach, describe, expect, it, vi } from 'vitest'
import { log } from '$lib/app/util/log'
import { XrpcClient, XrpcError } from '$lib/api/coves/xrpc'
import { load } from './+page'

vi.mock('$lib/app/util/log', () => ({ log: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('$lib/api/client.svelte', async () => {
  const { CovesClient } = await import('$lib/api/coves/client')
  return {
    coves: () =>
      new CovesClient({
        fetchFn: globalThis.fetch,
        baseUrl: 'https://api.coves.example',
      }),
  }
})

function search(params: string) {
  return load({
    url: new URL('/search?' + params, 'https://coves.example'),
    fetch: vi.fn(),
  } as unknown as Parameters<typeof load>[0])
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('search results', () => {
  it('does not send an empty query', async () => {
    const query = vi.spyOn(XrpcClient.prototype, 'query').mockResolvedValue({})
    expect(await search('q=+++')).toMatchObject({ results: [] })
    expect(query).not.toHaveBeenCalled()
  })

  it.each(['', '&type=unknown&sort=popular'])(
    'defaults to newest posts and trims the query (%s)',
    async (options) => {
      const feed = [{ post: { uri: 'post' } }]
      const query = vi
        .spyOn(XrpcClient.prototype, 'query')
        .mockResolvedValue({ feed })
      expect(await search('q=+sea+life+' + options)).toMatchObject({
        q: 'sea life',
        type: 'posts',
        sort: 'new',
        results: feed,
      })
      expect(query).toHaveBeenCalledExactlyOnceWith(
        'social.coves.feed.searchPosts',
        expect.objectContaining({ q: 'sea life', sort: 'new' }),
      )
    },
  )

  it('defaults to newest comments', async () => {
    const query = vi
      .spyOn(XrpcClient.prototype, 'query')
      .mockResolvedValue({ comments: [] })
    expect(await search('q=sea&type=comments')).toMatchObject({
      type: 'comments',
      sort: 'new',
    })
    expect(query).toHaveBeenCalledExactlyOnceWith(
      'social.coves.feed.searchComments',
      expect.objectContaining({ q: 'sea', sort: 'new' }),
    )
  })

  it.each([
    ['posts', 'relevance', 'social.coves.feed.searchPosts', 'feed'],
    ['comments', 'relevance', 'social.coves.feed.searchComments', 'comments'],
    ['comments', 'top', 'social.coves.feed.searchComments', 'comments'],
    ['posts', 'top', 'social.coves.feed.searchPosts', 'feed'],
    ['comments', 'new', 'social.coves.feed.searchComments', 'comments'],
  ])(
    'forwards the %s sort %s and opaque cursor',
    async (type, sort, nsid, field) => {
      const results = [{ post: { uri: 'post' }, comment: { uri: 'comment' } }]
      const query = vi.spyOn(XrpcClient.prototype, 'query').mockResolvedValue({
        [field]: results,
        cursor: 'next',
      })
      expect(
        await search(`q=sea&type=${type}&sort=${sort}&cursor=a%2Bb`),
      ).toMatchObject({
        type,
        sort,
        results,
        cursor: 'next',
      })
      expect(query).toHaveBeenCalledExactlyOnceWith(
        nsid,
        expect.objectContaining({ q: 'sea', sort, cursor: 'a+b' }),
      )
    },
  )

  it('preserves failed searches without logging the query or error text', async () => {
    vi.spyOn(XrpcClient.prototype, 'query').mockRejectedValue(
      new XrpcError(500, 'InternalError', 'sensitive detail'),
    )
    expect(await search('q=kelp&type=comments&sort=top')).toMatchObject({
      q: 'kelp',
      type: 'comments',
      sort: 'top',
      error: 'request-failed',
      results: [],
    })
    expect(log.error).toHaveBeenCalledOnce()
    const calls = JSON.stringify(vi.mocked(log.error).mock.calls, (_, value) =>
      value instanceof Error ? value.message : value,
    )
    expect(calls).not.toMatch(/kelp|sensitive detail/)
  })

  it('accepts 500 UTF-8 bytes and rejects 501 without making another request', async () => {
    const query = vi
      .spyOn(XrpcClient.prototype, 'query')
      .mockResolvedValue({ feed: [] })
    const term = 'é'.repeat(250)
    expect(await search('q=' + term)).toMatchObject({ q: term, results: [] })
    expect(query).toHaveBeenCalledOnce()
    expect(await search('q=' + term + 'x')).toMatchObject({
      error: 'query-too-long',
      results: [],
    })
    expect(query).toHaveBeenCalledOnce()
  })

  it('reports an invalid first-page query without redirecting', async () => {
    vi.spyOn(XrpcClient.prototype, 'query').mockRejectedValue(
      new XrpcError(400, 'InvalidRequest', 'Invalid query'),
    )
    expect(await search('q=sea')).toMatchObject({
      error: 'invalid-query',
      results: [],
    })
  })

  it.each(['InvalidCursor', 'InvalidRequest'])(
    'restarts a search without a stale cursor on %s',
    async (errorName) => {
      vi.spyOn(XrpcClient.prototype, 'query').mockRejectedValue(
        new XrpcError(400, errorName, 'Stale cursor'),
      )
      await expect(
        search('q=sea&type=posts&cursor=bad&sort=top'),
      ).rejects.toMatchObject({
        status: 307,
        location: '/search?q=sea&type=posts&sort=top',
      })
    },
  )

  it('preserves Retry-After on a sanitized rate limit error', async () => {
    vi.spyOn(XrpcClient.prototype, 'query').mockRejectedValue(
      new XrpcError(
        429,
        'RateLimitExceeded',
        'sensitive detail about kelp',
        37,
      ),
    )
    const result = search('q=kelp')
    await expect(result).rejects.toBeInstanceOf(XrpcError)
    await expect(result).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 37,
      message: expect.not.stringMatching(/kelp|sensitive detail/),
    })
  })

  it('propagates a backend outage without the upstream message', async () => {
    vi.spyOn(XrpcClient.prototype, 'query').mockRejectedValue(
      new XrpcError(503, 'Unavailable', 'sensitive detail about kelp'),
    )
    await expect(search('q=kelp')).rejects.toMatchObject({
      status: 503,
      message: expect.not.stringMatching(/kelp|sensitive detail/),
    })
  })

  it('propagates programming errors', async () => {
    const bug = new TypeError('Unexpected result shape')
    vi.spyOn(XrpcClient.prototype, 'query').mockRejectedValue(bug)
    await expect(search('q=sea')).rejects.toBe(bug)
  })

  it('forwards the community offset and defaults to relevance', async () => {
    const query = vi
      .spyOn(XrpcClient.prototype, 'query')
      .mockResolvedValue({ communities: [] })
    expect(await search('q=sea&type=communities&cursor=20')).toMatchObject({
      sort: 'relevance',
    })
    expect(query).toHaveBeenCalledExactlyOnceWith(
      'social.coves.community.search',
      expect.objectContaining({ q: 'sea', sort: 'relevance', cursor: '20' }),
    )
  })

  it('searches people without passing a post sort', async () => {
    const actors = [{ did: 'did:plc:sea' }]
    const query = vi
      .spyOn(XrpcClient.prototype, 'query')
      .mockResolvedValue({ actors, cursor: 'next' })
    expect(
      await search('q=sea&type=people&sort=top&cursor=a%2Bb'),
    ).toMatchObject({
      type: 'people',
      results: actors,
      cursor: 'next',
    })
    expect(query).toHaveBeenCalledExactlyOnceWith(
      'social.coves.actor.searchActors',
      expect.objectContaining({ q: 'sea', cursor: 'a+b' }),
    )
    expect(query.mock.calls[0]?.[1]).not.toHaveProperty('sort')
  })

  it.each([
    [22, '20'],
    [20, undefined],
  ])(
    'offers more communities only when the offset is below the total (%i)',
    async (total, next) => {
      const communities = [{ name: 'sea' }]
      const query = vi.spyOn(XrpcClient.prototype, 'query').mockResolvedValue({
        communities,
        cursor: 20,
        total,
      })
      const data = await search('q=sea&type=communities&sort=popular')
      expect(data).toMatchObject({ type: 'communities', results: communities })
      expect(data.cursor).toBe(next)
      expect(query).toHaveBeenCalledExactlyOnceWith(
        'social.coves.community.search',
        expect.objectContaining({ q: 'sea', sort: 'popular' }),
      )
    },
  )
})
