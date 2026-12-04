import { beforeEach, describe, expect, it, vi } from 'vitest'

// Server-side load: no Feed caching across calls, so each row starts clean.
vi.mock('$app/environment', () => ({
  browser: false,
  building: false,
  dev: true,
  version: 'test',
}))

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

beforeEach(() => {
  listCommunities.mockReset()
  searchCommunities.mockReset()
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
})
