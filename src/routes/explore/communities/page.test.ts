import { beforeEach, describe, expect, it, vi } from 'vitest'
import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'

// Server-side load: no Feed caching across calls, so each row starts clean.
vi.mock('$app/environment', () => ({
  browser: false,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$lib/app/util/log', () => ({ log: { error: vi.fn(), warn: vi.fn() } }))

const listCommunities = vi.fn()
const searchCommunities = vi.fn()

vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ listCommunities, searchCommunities }),
}))

const { load } = await import('./+page')

function makeArgs(search: string, query: string, sort: string) {
  return {
    url: new URL(`/explore/communities${search}`, 'http://localhost'),
    fetch: globalThis.fetch,
    params: {},
    parent: vi.fn().mockResolvedValue({ query, sort }),
  } as unknown as Parameters<typeof load>[0]
}

const community = {
  did: 'did:plc:community1',
  name: 'news',
  subscriberCount: 1,
  memberCount: 1,
  postCount: 1,
}

// JSON.stringify alone drops an Error's message.
function serialize(value: unknown): string {
  return JSON.stringify(value, (_, entry: unknown) =>
    entry instanceof Error
      ? { ...entry, name: entry.name, message: entry.message }
      : entry,
  )
}

function loggedCalls(): unknown[] {
  return [...vi.mocked(log.warn).mock.calls, ...vi.mocked(log.error).mock.calls]
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('explore communities load', () => {
  it.each([
    {
      name: 'list passes the URL cursor and returns the next cursor',
      search: '?sort=alphabetical&cursor=abc',
      query: '',
      sort: 'alphabetical',
      response: { communities: [community], cursor: 'next-1' },
      expectedList: { cursor: 'abc', sort: 'alphabetical' },
      expectedSearch: undefined,
      expectedCursor: 'next-1',
    },
    // Search responses match the backend wire shape: the cursor is a numeric
    // offset sent on every page, the last included, alongside the match total.
    {
      name: 'search passes the URL cursor and returns the next cursor while matches remain',
      search: '?q=news&cursor=40',
      query: 'news',
      sort: 'popular',
      response: {
        communities: Array.from({ length: 40 }, () => community),
        cursor: 80,
        total: 90,
      },
      expectedList: undefined,
      expectedSearch: { q: 'news', cursor: '40' },
      expectedCursor: '80',
    },
    {
      name: 'search on the last page returns no cursor',
      search: '?q=news&cursor=40',
      query: 'news',
      sort: 'popular',
      response: { communities: [community, community], cursor: 42, total: 42 },
      expectedList: undefined,
      expectedSearch: { q: 'news', cursor: '40' },
      expectedCursor: undefined,
    },
    {
      name: 'search with fewer matches than a page returns no cursor',
      search: '?q=news',
      query: 'news',
      sort: 'popular',
      response: { communities: [community], cursor: 1, total: 1 },
      expectedList: undefined,
      expectedSearch: { q: 'news' },
      expectedCursor: undefined,
    },
    {
      name: 'a response without a cursor returns no cursor',
      search: '?sort=alphabetical',
      query: '',
      sort: 'alphabetical',
      response: { communities: [community] },
      expectedList: { sort: 'alphabetical' },
      expectedSearch: undefined,
      expectedCursor: undefined,
    },
  ])(
    '$name',
    async ({
      search,
      query,
      sort,
      response,
      expectedList,
      expectedSearch,
      expectedCursor,
    }) => {
      listCommunities.mockResolvedValue(response)
      searchCommunities.mockResolvedValue(response)

      const result = await load(makeArgs(search, query, sort))

      if (expectedList) {
        expect(listCommunities).toHaveBeenCalledWith(
          expect.objectContaining(expectedList),
        )
        expect(searchCommunities).not.toHaveBeenCalled()
      }
      if (expectedSearch) {
        expect(searchCommunities).toHaveBeenCalledWith(
          expect.objectContaining(expectedSearch),
        )
        expect(listCommunities).not.toHaveBeenCalled()
      }
      expect(result.communities).toEqual(response.communities)
      expect((result as { cursor?: string }).cursor).toBe(expectedCursor)
    },
  )

  it('accepts a 500-byte query and rejects 501 bytes without a request', async () => {
    searchCommunities.mockResolvedValue({
      communities: [community],
      cursor: 1,
      total: 1,
    })
    const longest = 'é'.repeat(250)
    const tooLong = longest + 'x'

    expect(
      await load(makeArgs(`?q=${tooLong}`, tooLong, 'popular')),
    ).toMatchObject({ error: 'query-too-long', communities: [] })
    expect(searchCommunities).not.toHaveBeenCalled()
    expect(listCommunities).not.toHaveBeenCalled()

    expect(
      await load(makeArgs(`?q=${longest}`, longest, 'popular')),
    ).toMatchObject({ communities: [community] })
  })

  it.each([
    {
      name: 'search',
      search: '?q=kelp',
      query: 'kelp',
      message: 'Invalid query: kelp',
      expectedError: 'invalid-query',
    },
    {
      name: 'list',
      search: '',
      query: '',
      message: 'Invalid request',
      expectedError: 'request-failed',
    },
  ])(
    'reports a rejected first-page $name as $expectedError',
    async ({ search, query, message, expectedError }) => {
      const failure = new XrpcError(400, 'InvalidRequest', message)
      listCommunities.mockRejectedValue(failure)
      searchCommunities.mockRejectedValue(failure)

      await expect(
        load(makeArgs(search, query, 'popular')),
      ).resolves.toMatchObject({ error: expectedError, communities: [] })
      expect(serialize(loggedCalls())).not.toContain('kelp')
    },
  )

  it.each([
    {
      name: 'list',
      search: '?sort=new&cursor=bad',
      query: '',
      errorName: 'InvalidRequest',
      location: '/explore/communities?sort=new',
    },
    {
      name: 'search',
      search: '?q=news&sort=new&cursor=bad',
      query: 'news',
      errorName: 'InvalidCursor',
      location: '/explore/communities?q=news&sort=new',
    },
  ])(
    'restarts the $name without its cursor on $errorName',
    async ({ search, query, errorName, location }) => {
      const failure = new XrpcError(400, errorName, 'Bad cursor')
      listCommunities.mockRejectedValue(failure)
      searchCommunities.mockRejectedValue(failure)

      await expect(load(makeArgs(search, query, 'new'))).rejects.toMatchObject({
        status: 307,
        location,
      })
    },
  )

  it.each([
    { status: 429, errorName: 'RateLimitExceeded', retryAfterSeconds: 37 },
    { status: 503, errorName: 'Unavailable', retryAfterSeconds: 5 },
  ])(
    'rethrows a $status search failure without exposing the query',
    async ({ status, errorName, retryAfterSeconds }) => {
      searchCommunities.mockRejectedValue(
        new XrpcError(
          status,
          errorName,
          'sensitive detail about kelp',
          retryAfterSeconds,
        ),
      )

      const thrown: unknown = await load(
        makeArgs('?q=kelp', 'kelp', 'popular'),
      ).then(
        () => undefined,
        (error: unknown) => error,
      )

      expect(thrown).toBeInstanceOf(XrpcError)
      expect(thrown).toMatchObject({
        status,
        retryAfterSeconds,
        // Logs keep an error's message but not its status.
        message: expect.stringContaining(String(status)),
      })
      expect(serialize({ thrown, logged: loggedCalls() })).not.toMatch(
        /kelp|sensitive detail/,
      )
    },
  )

  it.each([
    { status: 429, errorName: 'RateLimitExceeded', retryAfterSeconds: 37 },
    { status: 503, errorName: 'Unavailable', retryAfterSeconds: undefined },
  ])(
    'rethrows a $status list failure unchanged',
    async ({ status, errorName, retryAfterSeconds }) => {
      const failure = new XrpcError(
        status,
        errorName,
        'Upstream failure',
        retryAfterSeconds,
      )
      listCommunities.mockRejectedValue(failure)

      await expect(load(makeArgs('', '', 'popular'))).rejects.toBe(failure)
    },
  )
})
