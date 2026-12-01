// @vitest-environment jsdom
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { flushSync } from 'svelte'
import { profile } from '$lib/app/state/auth.svelte'
import { XrpcError } from '$lib/api/coves/xrpc'
import type {
  AppealQueueEntry,
  AtUri,
  CID,
  ListAppealsOutput,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import {
  alice,
  createGenerationFactory,
  createSessionActions,
} from '$lib/feature/notification/notification-test-harness'

// The real profile runs its browser path (storage, `expireSession`) only
// with `browser` true and the client svelte runtime.
vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$lib/app/state/instance/env', () => ({
  DEFAULT_INSTANCE_URL: 'http://localhost:8081',
  LINKED_INSTANCE_URL: undefined,
}))
vi.mock('$app/navigation', () => ({
  invalidate: vi.fn(async () => {}),
  invalidateAll: vi.fn(async () => {}),
  goto: vi.fn(),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
}))
vi.mock('$app/state', () => ({
  page: {
    url: new URL('http://localhost/modlog/appeals'),
    data: {},
    params: {},
    route: { id: '/modlog/appeals' },
    status: 200,
    state: {},
  },
  navigating: { to: null },
}))
const { svelteClientEntry, mockCovesMethods } = vi.hoisted(() => ({
  svelteClientEntry: async (subpath: string): Promise<unknown> => {
    const { createRequire } = await import('node:module')
    const require_ = createRequire(import.meta.url)
    return await import(
      /* @vite-ignore */
      require_.resolve('svelte/package.json').replace('package.json', subpath)
    )
  },
  mockCovesMethods: {
    getViewerAuthority: vi.fn(),
    listAppeals: vi.fn(),
  },
}))
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)
vi.mock('$lib/api/client.svelte', () => ({ coves: () => mockCovesMethods }))

import { load } from './+page'

const nextGeneration = createGenerationFactory('appeals-load-generation')
const { signIn } = createSessionActions(
  () => ({ profile, svelte: { flushSync } }),
  nextGeneration,
)

/** The part of the root layout data the load reads. */
interface LayoutSession {
  session: { authenticated: boolean } | null
  sessionExpired: boolean
}

const signedOutLayout: LayoutSession = { session: null, sessionExpired: false }
const signedInLayout: LayoutSession = {
  session: { authenticated: true },
  sessionExpired: false,
}

const appeal: AppealQueueEntry = {
  subject: 'at://did:plc:author/social.coves.community.postv2/p1' as AtUri,
  subjectType: 'post',
  reasons: ['appeal'],
  reportCount: 1,
  firstReportedAt: '2026-11-29T10:00:00.000Z',
  lastReportedAt: '2026-11-29T10:00:00.000Z',
  appealId: '9007199254740993',
  appealedActionId: 'l1',
  subjectCid: 'bafy-appealed' as CID,
  appealReason: 'It is a painting.',
  appellantDid: 'did:plc:author' as DID,
}
const pageOne: ListAppealsOutput = { appeals: [appeal], cursor: 'c-2' }

/**
 * SvelteKit's tracked URL throws on `url.hash` during load; the URL passed in
 * does the same, so a load that reads the hash fails here.
 */
function loadUrl(href: string): URL {
  const url = new URL(href)
  Object.defineProperty(url, 'hash', {
    get() {
      throw new Error('Cannot access url.hash during load')
    },
  })
  return url
}

type LoadResult = Awaited<ReturnType<typeof load>>

/** Runs the load; returns what it returned or what it threw. */
async function runLoad(
  href: string,
  layout: LayoutSession,
): Promise<{ returned?: LoadResult; thrown?: unknown }> {
  try {
    const returned = await load({
      url: loadUrl(href),
      fetch: vi.fn<typeof fetch>(),
      params: {},
      parent: async () => layout,
    } as unknown as Parameters<typeof load>[0])
    return { returned }
  } catch (thrown) {
    return { thrown }
  }
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('__VERSION__', 'test')
  vi.stubGlobal('fetch', vi.fn<typeof fetch>())
  profile.syncFromServer(undefined)
  flushSync()
  mockCovesMethods.getViewerAuthority.mockReset()
  mockCovesMethods.getViewerAuthority.mockResolvedValue({
    instanceAdmin: true,
  })
  mockCovesMethods.listAppeals.mockReset()
  mockCovesMethods.listAppeals.mockResolvedValue(pageOne)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

afterAll(() => profile.mainEffect())

describe('appeals page load', () => {
  it('D2: loads page one of the appeal queue for a signed-in admin', async () => {
    signIn(alice)

    const { returned, thrown } = await runLoad(
      'https://web.example.invalid/modlog/appeals',
      signedInLayout,
    )

    expect(thrown).toBeUndefined()
    expect(returned).toEqual({ appeals: [appeal], cursor: 'c-2' })
    expect(mockCovesMethods.listAppeals.mock.calls[0]?.[0]?.cursor).toBe(
      undefined,
    )
  })

  it('D2: returns no cursor on the last page', async () => {
    signIn(alice)
    mockCovesMethods.listAppeals.mockResolvedValue({ appeals: [] })

    const { returned } = await runLoad(
      'https://web.example.invalid/modlog/appeals',
      signedInLayout,
    )

    expect(returned).toEqual({ appeals: [] })
  })

  it('D2: loads for an admin whose stored profile is still the guest', async () => {
    // Cold entry after the OAuth callback: the cookie holds the session, but
    // the root layout has not yet synced the profile from it.
    expect(profile.isAuthenticated, 'precondition: stored guest').toBe(false)

    const { returned } = await runLoad(
      'https://web.example.invalid/modlog/appeals',
      signedInLayout,
    )

    expect(returned).toEqual({ appeals: [appeal], cursor: 'c-2' })
  })

  it('D2: a signed-in non-admin gets 403 and no queue request', async () => {
    signIn(alice)
    mockCovesMethods.getViewerAuthority.mockResolvedValue({
      instanceAdmin: false,
    })

    const { thrown } = await runLoad(
      'https://web.example.invalid/modlog/appeals',
      signedInLayout,
    )

    expect(thrown).toMatchObject({ status: 403 })
    expect(mockCovesMethods.listAppeals).not.toHaveBeenCalled()
  })

  it('D2: a Forbidden queue answer is 403', async () => {
    signIn(alice)
    mockCovesMethods.listAppeals.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not an admin'),
    )

    const { thrown } = await runLoad(
      'https://web.example.invalid/modlog/appeals',
      signedInLayout,
    )

    expect(thrown).toMatchObject({ status: 403 })
  })

  it.each([
    {
      href: 'https://web.example.invalid/modlog/appeals',
      location: '/login?redirect=%2Fmodlog%2Fappeals',
    },
    {
      href: 'https://web.example.invalid/modlog/appeals?x=1#top',
      location: '/login?redirect=%2Fmodlog%2Fappeals%3Fx%3D1',
    },
  ])(
    'D2: redirects a signed-out visitor to $location',
    async ({ href, location }) => {
      const { thrown } = await runLoad(href, signedOutLayout)

      expect(thrown).toMatchObject({ status: 302, location })
      expect(mockCovesMethods.listAppeals).not.toHaveBeenCalled()
    },
  )

  it('D2: redirects a stored signed-in profile when the request has no session', async () => {
    signIn(alice)

    const { thrown } = await runLoad(
      'https://web.example.invalid/modlog/appeals',
      signedOutLayout,
    )

    expect(thrown).toMatchObject({
      status: 302,
      location: '/login?redirect=%2Fmodlog%2Fappeals',
    })
  })

  it.each(['getViewerAuthority', 'listAppeals'] as const)(
    'F8: an AuthRequired answer from %s keeps the page awaiting login',
    async (method) => {
      signIn(alice)
      mockCovesMethods[method].mockRejectedValue(
        new XrpcError(401, 'AuthRequired', 'session expired'),
      )

      const { returned, thrown } = await runLoad(
        'https://web.example.invalid/modlog/appeals',
        signedInLayout,
      )

      expect(thrown).toBeUndefined()
      expect(returned).toEqual({ appeals: [], awaitingLogin: true })
    },
  )

  it('F8: a stale expired profile does not hold the page once the server session is live again', async () => {
    signIn(alice)
    profile.expireSession(profile.sessionGeneration)
    flushSync()
    expect(profile.sessionExpired, 'precondition: stale expired').toBe(true)

    const { returned, thrown } = await runLoad(
      'https://web.example.invalid/modlog/appeals',
      signedInLayout,
    )

    expect(thrown).toBeUndefined()
    expect(returned).toEqual({ appeals: [appeal], cursor: 'c-2' })
  })

  it('D2: keeps the page for an expired session, on the profile or in the layout, without a queue request', async () => {
    signIn(alice)
    profile.expireSession(profile.sessionGeneration)
    flushSync()
    expect(profile.sessionExpired, 'precondition: expired').toBe(true)
    const onProfile = await runLoad(
      'https://web.example.invalid/modlog/appeals',
      signedOutLayout,
    )
    expect(onProfile.thrown, 'expired on the profile').toBeUndefined()

    profile.syncFromServer(undefined)
    flushSync()
    expect(profile.sessionExpired, 'precondition: not expired').toBe(false)
    const inLayout = await runLoad(
      'https://web.example.invalid/modlog/appeals',
      { session: null, sessionExpired: true },
    )
    expect(inLayout.thrown, 'expired in the layout').toBeUndefined()

    expect(mockCovesMethods.listAppeals).not.toHaveBeenCalled()
  })
})
