import { beforeEach, describe, expect, it, vi } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks
//
// Unlike the post-page loader test, this one runs against the *real* feed cache
// (`$lib/feature/feeds/feed.svelte`) with `browser` forced to `true`. That is
// the whole point: every community shares the route ID `/c/[handle=handle]`, so
// the cache hands the same `Feed` instance back on the next navigation, and the
// regression under test is the loader's init closure reading community/sort
// from the *first* load run instead of from the params it is handed.
// ---------------------------------------------------------------------------

vi.mock('$app/environment', () => ({
  browser: true,
  dev: false,
  building: false,
  version: 'test',
}))

const mockCovesMethods = vi.hoisted(() => ({
  getCommunityFeed: vi.fn(),
  getCommunity: vi.fn(),
  getModerators: vi.fn(),
  getProfile: vi.fn(),
}))

// Keeps `error` as well: the feed cache logs its own fetch failures.
const mockLog = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }))

vi.mock('$lib/app/util/log', () => ({ log: mockLog }))

// Every `func` the loader builds a client with, in call order. The loader calls
// `coves({ func: fetch })` inside its init closure, so this records which
// navigation's `fetch` each refetch actually ran through.
const clientFetchArgs = vi.hoisted(() => [] as unknown[])

vi.mock('$lib/api/client.svelte', () => ({
  coves: ({ func }: { func: unknown }) => {
    clientFetchArgs.push(func)
    return mockCovesMethods
  },
}))

// `feed.svelte.ts` imports `profile` purely for its cache-clearing effect; the
// real module reads localStorage at import time, which node has no notion of.
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: { meta: { profile: undefined } },
}))

// Mutable so a test can stand in a different saved default; reset per test.
const mockSettings = vi.hoisted(() => ({
  defaultSort: { sort: 'hot', timeframe: 'all' },
}))

vi.mock('$lib/app/state/settings.svelte', () => ({
  settings: mockSettings,
  // What the server builds its request from: it has no saved settings.
  defaultSettings: { defaultSort: { sort: 'hot', timeframe: 'all' } },
}))

// Pins the local instance domain the canonical-URL redirect compares against.
vi.mock('$env/dynamic/public', () => ({
  env: { PUBLIC_INSTANCE_URL: 'https://coves.social' },
}))

// Extra fields merged into every mocked getCommunity() response, so a test can
// stand in an AppView that serves `name`/`origin`; reset per test.
const mockCommunityFields = vi.hoisted(
  () => ({}) as { name?: string; origin?: string; originUrl?: string },
)

// `$lib/api/coves/sort` is deliberately NOT mocked: `resolveFeedSort` is pure and
// dependency-free, so running the real one exercises the URL-vs-saved-defaults
// precedence end to end rather than re-implementing it here.

import { XrpcError } from '$lib/api/coves/xrpc'
import { feeds } from '$lib/feature/feeds/feed.svelte'
import { load } from './+page'

// The loader only destructures { params, fetch, url, route }; supplying those
// four is sufficient at runtime. Cast to the full LoadEvent for the type, the
// same way the repo's other load tests do.
function makeArgs(
  handle: string,
  query = '',
  fetchFn: typeof globalThis.fetch = globalThis.fetch,
): Parameters<typeof load>[0] {
  return {
    params: { handle },
    url: new URL(`https://coves.test/c/${handle}${query}`),
    fetch: fetchFn,
    route: { id: '/c/[handle=handle]' },
  } as unknown as Parameters<typeof load>[0]
}

/** A distinguishable stand-in for a single navigation's `fetch`. */
function sentinelFetch(): typeof globalThis.fetch {
  return vi.fn() as unknown as typeof globalThis.fetch
}

/** The page data's `moderators`, read without assuming the key exists. */
function moderatorsOf(result: object): unknown {
  return 'moderators' in result ? result.moderators : undefined
}

function feedResponse(community: string) {
  return {
    feed: [{ post: { rkey: `post-in-${community}` } }],
    cursor: `cursor-${community}`,
  }
}

describe('community loader', () => {
  beforeEach(() => {
    mockCovesMethods.getCommunityFeed.mockReset()
    mockCovesMethods.getCommunity.mockReset()
    clientFetchArgs.length = 0
    mockSettings.defaultSort = { sort: 'hot', timeframe: 'all' }
    delete mockCommunityFields.name
    delete mockCommunityFields.origin
    delete mockCommunityFields.originUrl
    mockCovesMethods.getModerators.mockReset()
    mockCovesMethods.getProfile.mockReset()
    mockLog.warn.mockReset()
    mockLog.error.mockReset()
    // The cache is module-level state shared across tests.
    feeds.clear()

    mockCovesMethods.getCommunityFeed.mockImplementation(
      ({ community }: { community: string }) =>
        Promise.resolve(feedResponse(community)),
    )
    mockCovesMethods.getCommunity.mockImplementation(
      ({ community }: { community: string }) =>
        Promise.resolve({
          did: `did:plc:${community}`,
          handle: community,
          ...mockCommunityFields,
        }),
    )
  })

  it('avoids repeating the community header in the sidebar', async () => {
    const result = await load(makeArgs('news.coves.social'))

    expect(result).toHaveProperty('slots.sidebar.props.showHeader', false)
  })

  it('fetches the requested community and returns its feed', async () => {
    const result = await load(makeArgs('news.coves.social'))

    expect(mockCovesMethods.getCommunityFeed).toHaveBeenCalledWith(
      expect.objectContaining({ community: 'news.coves.social', sort: 'hot' }),
    )
    expect(result.community).toMatchObject({ handle: 'news.coves.social' })
    expect(result.feed).toEqual(feedResponse('news.coves.social').feed)
  })

  it('refetches the new community when navigating between communities on the cached feed', async () => {
    await load(makeArgs('news.coves.social'))
    const result = await load(makeArgs('linux.coves.social'))

    // The cached Feed's init closure must read the current navigation's handle
    // rather than capturing the first community's handle.
    expect(mockCovesMethods.getCommunityFeed).toHaveBeenLastCalledWith(
      expect.objectContaining({ community: 'linux.coves.social' }),
    )
    expect(mockCovesMethods.getCommunity).toHaveBeenLastCalledWith({
      community: 'linux.coves.social',
    })
    expect(result.community).toMatchObject({ handle: 'linux.coves.social' })
    expect(result.feed).toEqual(feedResponse('linux.coves.social').feed)
  })

  it('refetches with the new sort when the sort changes on the same community', async () => {
    await load(makeArgs('news.coves.social'))
    await load(makeArgs('news.coves.social', '?sort=top&timeframe=week'))

    expect(mockCovesMethods.getCommunityFeed).toHaveBeenLastCalledWith(
      expect.objectContaining({
        community: 'news.coves.social',
        sort: 'top',
        timeframe: 'week',
      }),
    )
  })

  it("applies the viewer's saved timeframe when the URL names no sort", async () => {
    mockSettings.defaultSort = { sort: 'top', timeframe: 'week' }

    await load(makeArgs('news.coves.social'))

    // The saved timeframe only rides along when the sort itself came from
    // settings, so a bare URL must reach the API as top/week.
    expect(mockCovesMethods.getCommunityFeed).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'top', timeframe: 'week' }),
    )
  })

  it('refetches through the newest navigation fetch, not the first one', async () => {
    const firstFetch = sentinelFetch()
    const secondFetch = sentinelFetch()

    await load(makeArgs('news.coves.social', '', firstFetch))
    expect(clientFetchArgs).toContain(firstFetch)
    clientFetchArgs.length = 0
    await load(makeArgs('linux.coves.social', '', secondFetch))

    // The cached Feed reruns an init closure, and that closure captures its
    // navigation's `fetch`. Without `setFetch` the stale first closure runs,
    // so the refetch would go out through a fetch belonging to a navigation
    // SvelteKit has already torn down. Every client the second load builds
    // (feed refetch and roster alike) must use the second fetch.
    expect(clientFetchArgs).toContain(secondFetch)
    expect(clientFetchArgs.filter((func) => func !== secondFetch)).toEqual([])
  })

  it('surfaces an XRPC 404 as a routable 404', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockCovesMethods.getCommunityFeed.mockRejectedValue(
      new XrpcError(404, 'NotFound', 'Community not found'),
    )

    await expect(load(makeArgs('ghost.coves.social'))).rejects.toMatchObject({
      status: 404,
    })

    consoleError.mockRestore()
  })

  it('surfaces an XRPC 400 (unparseable identifier) as a routable 404', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockCovesMethods.getCommunityFeed.mockRejectedValue(
      new XrpcError(400, 'InvalidRequest', 'invalid identifier'),
    )

    await expect(load(makeArgs('gaming'))).rejects.toMatchObject({
      status: 404,
    })

    consoleError.mockRestore()
  })

  it("surfaces the community feed's CommunityNotFound as a routable 404", async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockCovesMethods.getCommunityFeed.mockRejectedValue(
      new XrpcError(404, 'CommunityNotFound', 'Community not found'),
    )

    await expect(load(makeArgs('ghost.coves.social'))).rejects.toMatchObject({
      status: 404,
    })

    consoleError.mockRestore()
  })

  it("does not report the proxy's own 400 as a missing community", async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    // Server loads go through /api/proxy, which answers a request it refuses
    // (bad path, bad session header) with a 400 of its own.
    const proxyError = new XrpcError(400, 'Bad Request', 'Invalid path')
    mockCovesMethods.getCommunityFeed.mockRejectedValue(proxyError)

    await expect(load(makeArgs('news.coves.social'))).rejects.toBe(proxyError)

    consoleError.mockRestore()
  })

  const invalidCursor = () =>
    new XrpcError(400, 'InvalidCursor', 'Invalid pagination cursor')
  it.each([
    {
      name: 'redirects a stale cursor to the same page without it',
      query: '?sort=new&cursor=STALE',
      makeError: invalidCursor,
      expected: { status: 302, location: '/c/tech?sort=new' },
    },
    {
      name: 'redirects a lone stale cursor to the bare path',
      query: '?cursor=STALE',
      makeError: invalidCursor,
      expected: { status: 302, location: '/c/tech' },
    },
    {
      name: 'rethrows InvalidCursor when the URL carried no cursor',
      query: '',
      makeError: invalidCursor,
      expected: 'rethrown',
    },
    {
      name: "rethrows the proxy's own 400 even with a cursor",
      query: '?cursor=STALE',
      makeError: () => new XrpcError(400, 'Bad Request', 'Invalid path'),
      expected: 'rethrown',
    },
  ] as const)(
    'handles an InvalidCursor feed error: $name',
    async ({ query, makeError, expected }) => {
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {})
      const feedError = makeError()
      mockCovesMethods.getCommunityFeed.mockRejectedValue(feedError)

      const outcome = load(makeArgs('tech', query))
      if (expected === 'rethrown') {
        await expect(outcome).rejects.toBe(feedError)
      } else {
        await expect(outcome).rejects.toMatchObject(expected)
      }

      consoleError.mockRestore()
    },
  )

  it('reports whether it built the request the server rendered', async () => {
    expect(
      (await load(makeArgs('news.coves.social'))).matchesServerRender,
    ).toBe(true)

    // The server never sees a saved sort: before hydration, its rows are
    // another feed's.
    mockSettings.defaultSort = { sort: 'new', timeframe: 'all' }
    expect(
      (await load(makeArgs('news.coves.social'))).matchesServerRender,
    ).toBe(false)
    expect(
      (await load(makeArgs('news.coves.social', '?sort=hot')))
        .matchesServerRender,
    ).toBe(true)
  })

  it('B7: reports the invitation marker from the query', async () => {
    const marked = await load(makeArgs('tech', '?invitation=1'))
    const unmarked = await load(makeArgs('tech'))

    expect(marked.invitationMarker).toBe(true)
    expect(unmarked.invitationMarker).toBe(false)
  })

  it('refetches the community when an invitation link follows a cached visit with the same feed params', async () => {
    await load(makeArgs('tech'))
    mockCovesMethods.getCommunity.mockResolvedValueOnce({
      did: 'did:plc:tech',
      handle: 'tech',
      viewer: { invitation: { role: 'moderator' } },
    })

    const result = await load(makeArgs('tech', '?invitation=1'))

    expect(mockCovesMethods.getCommunity).toHaveBeenCalledTimes(2)
    expect(result.community).toMatchObject({
      viewer: { invitation: { role: 'moderator' } },
    })
    expect(result.invitationMarker).toBe(true)
  })

  describe('moderator roster', () => {
    beforeEach(() => {
      mockCovesMethods.getModerators.mockResolvedValue({
        community: 'did:plc:news.coves.social',
        owner: {
          subject: 'did:plc:alice',
          role: 'owner',
          createdAt: '2026-10-01T00:00:00.000Z',
        },
        moderators: [],
      })
      mockCovesMethods.getProfile.mockResolvedValue({
        did: 'did:plc:alice',
        handle: 'alice.local.coves.dev',
        createdAt: '2026-01-01T00:00:00.000Z',
      })
    })

    it.each([
      {
        community: 'a hosted community',
        originUrl: undefined,
        moderators: [
          {
            did: 'did:plc:alice',
            role: 'owner',
            handle: 'alice.local.coves.dev',
          },
        ],
        readsModerators: true,
      },
      {
        community: 'a bridged community',
        originUrl: 'https://lemmy.world/c/news',
        moderators: undefined,
        readsModerators: false,
      },
    ])(
      'for $community, returns moderators $moderators',
      async ({ originUrl, moderators, readsModerators }) => {
        if (originUrl) mockCommunityFields.originUrl = originUrl

        const result = await load(makeArgs('news.coves.social'))

        expect(moderatorsOf(result)).toEqual(moderators)
        if (!readsModerators) {
          expect(mockCovesMethods.getModerators).not.toHaveBeenCalled()
        }
      },
    )

    it('still renders the page when the roster read fails, logging only the error name', async () => {
      const failure = new XrpcError(500, 'InternalServerError', 'secret-detail')
      mockCovesMethods.getModerators.mockRejectedValue(failure)

      const result = await load(makeArgs('news.coves.social'))

      expect(result.community).toMatchObject({ handle: 'news.coves.social' })
      expect(result.feed).toEqual(feedResponse('news.coves.social').feed)
      expect(moderatorsOf(result)).toBeUndefined()
      expect(mockLog.warn).toHaveBeenCalledWith(
        '[community] moderators read failed',
        undefined,
        { errorName: 'InternalServerError' },
      )
      const logArguments = [
        ...mockLog.warn.mock.calls,
        ...mockLog.error.mock.calls,
      ].flat()
      expect(logArguments).not.toContain(failure)
      expect(JSON.stringify(logArguments)).not.toContain('secret-detail')
    })
  })

  describe('canonical URL redirect', () => {
    it('redirects a legacy DNS handle to the bare name of a local community', async () => {
      mockCommunityFields.name = 'gaming'
      mockCommunityFields.origin = 'coves.social'

      await expect(load(makeArgs('gaming.coves.social'))).rejects.toMatchObject(
        { status: 302, location: '/c/gaming' },
      )
    })

    it('redirects name@<local domain> to the bare name', async () => {
      mockCommunityFields.name = 'gaming'
      mockCommunityFields.origin = 'coves.social'

      await expect(load(makeArgs('gaming@coves.social'))).rejects.toMatchObject(
        { status: 302, location: '/c/gaming' },
      )
    })

    it('redirects a DID to the canonical form, keeping the query string', async () => {
      mockCommunityFields.name = 'gaming'
      mockCommunityFields.origin = 'coves.social'

      await expect(
        load(makeArgs('did:plc:gaming', '?sort=top&timeframe=week')),
      ).rejects.toMatchObject({
        status: 302,
        location: '/c/gaming?sort=top&timeframe=week',
      })
    })

    it('redirects a bridge handle to name@origin with a literal @', async () => {
      mockCommunityFields.name = 'comicstrips'
      mockCommunityFields.origin = 'lemmy.world'

      await expect(
        load(makeArgs('comicstrips.lemmy-world.tdpl.io')),
      ).rejects.toMatchObject({
        status: 302,
        location: '/c/comicstrips@lemmy.world',
      })
    })

    it('does not redirect when the requested param is already canonical', async () => {
      mockCommunityFields.name = 'gaming'
      mockCommunityFields.origin = 'coves.social'

      const result = await load(makeArgs('gaming'))
      expect(result.community).toMatchObject({ name: 'gaming' })
    })

    it('does not redirect a canonical remote address', async () => {
      mockCommunityFields.name = 'comicstrips'
      mockCommunityFields.origin = 'lemmy.world'

      await expect(
        load(makeArgs('comicstrips@lemmy.world')),
      ).resolves.toBeDefined()
    })

    it('redirects a differently-cased name to the lower-case canonical form', async () => {
      mockCommunityFields.name = 'Gaming'
      mockCommunityFields.origin = 'Coves.Social'

      await expect(load(makeArgs('Gaming'))).rejects.toMatchObject({
        status: 302,
        location: '/c/gaming',
      })
      // ...and the target is stable, so the second hop does not bounce back.
      await expect(load(makeArgs('gaming'))).resolves.toBeDefined()
    })

    it('does not redirect a community whose name is a static /profile segment', async () => {
      mockCommunityFields.name = 'settings'
      mockCommunityFields.origin = 'coves.social'

      await expect(load(makeArgs('settings'))).resolves.toBeDefined()
    })

    it('does not redirect when the AppView serves no origin', async () => {
      mockCommunityFields.name = 'gaming'

      const result = await load(makeArgs('gaming.coves.social'))
      expect(result.community).toMatchObject({ handle: 'gaming.coves.social' })
    })

    it('sends the requested param to the AppView unchanged', async () => {
      mockCommunityFields.name = 'gaming'
      mockCommunityFields.origin = 'coves.social'

      await load(makeArgs('gaming'))

      expect(mockCovesMethods.getCommunity).toHaveBeenLastCalledWith({
        community: 'gaming',
      })
      expect(mockCovesMethods.getCommunityFeed).toHaveBeenLastCalledWith(
        expect.objectContaining({ community: 'gaming' }),
      )
    })
  })
})
