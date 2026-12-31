import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { coves } from './client.svelte'
import type { AtUri } from './coves/types'
import { load } from '../../routes/+page'

const cachedProfile = vi.hoisted(() => ({
  current: {
    type: 'authenticated',
    did: 'did:plc:mayalin',
    instance: 'https://selected.test',
  },
  isAuthenticated: true,
  sessionGeneration: 'rendered-session' as string | undefined,
}))

beforeEach(() => {
  vi.stubGlobal('__VERSION__', 'test')
  cachedProfile.sessionGeneration = 'rendered-session'
})
afterEach(() => {
  vi.unstubAllGlobals()
})

vi.mock('$app/environment', () => ({
  browser: true,
  dev: false,
  building: false,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$lib/app/state/instance.svelte', () => ({
  DEFAULT_INSTANCE_URL: 'https://default.test',
}))
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: cachedProfile,
}))
vi.mock('$app/state', () => ({ page: {} }))
vi.mock('$lib/app/state/settings.svelte', () => ({
  settings: {
    defaultSort: { feed: 'timeline', sort: 'hot', timeframe: 'all' },
  },
  defaultSettings: {
    defaultSort: { feed: 'discover', sort: 'hot', timeframe: 'all' },
  },
}))
vi.mock('$lib/app/state/i18n', () => ({
  t: { get: (key: string) => key },
}))
vi.mock('$lib/ui/kit/icon', () => ({ ChevronsUp: () => {} }))
vi.mock('$lib/feature/feeds/feed.svelte', () => ({
  feed: (
    _routeId: string,
    loadFeed: (params: Record<string, unknown>) => Promise<unknown>,
  ) => ({ load: loadFeed }),
}))

const subject =
  'at://did:plc:mayalin/social.coves.community.postv2/naptime' as AtUri
const observed = { subject, saveVersion: 'opaque+/=' }

it('binds the initial home timeline request to the parent session before layout adoption', async () => {
  cachedProfile.sessionGeneration = undefined
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ feed: [] }))

  const result = await load({
    url: new URL('https://selected.test/'),
    fetch,
    route: { id: '/' },
    parent: async () => ({
      session: {
        authenticated: true,
        account: cachedProfile.current,
        sessionGeneration: 'parent-session',
      },
    }),
  } as unknown as Parameters<typeof load>[0])
  await result.feed.value

  const requests = fetch.mock.calls.map(
    ([input, init]) =>
      new Request(new URL(String(input), 'https://selected.test'), init),
  )
  const timeline = requests.find(
    (request) =>
      new URL(request.url).pathname ===
      '/api/proxy/xrpc/social.coves.feed.getTimeline',
  )
  expect(timeline).toBeDefined()
  expect(timeline?.headers.get('X-Coves-Session-Generation')).toBe(
    'parent-session',
  )
})

it('routes owner-only paging and bookmark writes through the local proxy bound to the rendered session', async () => {
  const page = { items: [], syncState: 'delayed', cursor: 'next' }
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json(observed))
    .mockResolvedValueOnce(Response.json(observed))
  const client = coves({ func: fetch })
  const params = { filter: 'comments' as const, cursor: 'opaque+/=', limit: 12 }
  await expect(client.getSaved(params)).resolves.toEqual(page)
  await expect(client.createBookmark({ subject })).resolves.toEqual(observed)
  await expect(client.deleteBookmark(observed)).resolves.toEqual(observed)
  const requests = fetch.mock.calls.map(
    ([input, init]) =>
      new Request(new URL(String(input), 'https://selected.test'), init),
  )
  expect(
    fetch.mock.calls.map(
      ([input, init]) =>
        `${init?.method ?? 'GET'} ${String(input).split('?')[0]}`,
    ),
  ).toEqual([
    'GET /api/proxy/xrpc/social.coves.actor.getSaved',
    'POST /api/proxy/xrpc/social.coves.feed.bookmark.create',
    'POST /api/proxy/xrpc/social.coves.feed.bookmark.delete',
  ])
  expect(Object.fromEntries(new URL(requests[0].url).searchParams)).toEqual({
    ...params,
    limit: '12',
  })
  expect(await requests[1].json()).toEqual({ subject })
  expect(await requests[2].json()).toEqual(observed)
  for (const request of requests)
    expect(request.headers.get('X-Coves-Session-Generation')).toBe(
      'rendered-session',
    )
})

it.each([
  [502, { error: 'Bad Gateway' }, 'OutcomeUnknown'],
  [504, { error: 'Gateway Timeout' }, 'OutcomeUnknown'],
  [200, { subject }, 'OutcomeUnknown'],
  [200, { ...observed, subject: `${subject}2` }, 'OutcomeUnknown'],
  [503, { error: 'TemporarilyUnavailable' }, 'TemporarilyUnavailable'],
])(
  'classifies create response %i %j as %s',
  async (status, body, errorName) => {
    const client = coves({ func: async () => Response.json(body, { status }) })
    await expect(client.createBookmark({ subject })).rejects.toMatchObject({
      errorName,
    })
  },
)

it('does not confirm removal of a different version', async () => {
  const client = coves({
    func: async () => Response.json({ subject, saveVersion: 'other' }),
  })
  await expect(client.deleteBookmark(observed)).rejects.toMatchObject({
    errorName: 'OutcomeUnknown',
  })
})
