// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import type {
  CommunityViewDetailed,
  CommunityViewerState,
} from '$lib/api/coves/types'
import { mockDefaultTimezone } from '$lib/feature/post/media/bluesky-time.fixture'
import type { DID, Handle } from '$lib/types/atproto'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    state: {},
    url: new URL('http://localhost/c/gardening'),
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}))
const api = vi.hoisted(() => ({
  getCommunityFeed: vi.fn(),
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: {
    current: {
      type: 'authenticated',
      did: 'did:plc:viewer',
      handle: 'viewer.test',
      jwt: 'authenticated',
    },
    isAuthenticated: true,
    meta: { profile: 'viewer' },
    sessionExpired: false,
    isMod: () => false,
  },
}))
async function svelteClientEntry(subpath: string): Promise<unknown> {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */ require_
      .resolve('svelte/package.json')
      .replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)

import CommunityPage from './+page.svelte'

type CommunityPageData = ComponentProps<typeof CommunityPage>['data']

const community: CommunityViewDetailed = {
  did: 'did:plc:gardening' as DID,
  handle: 'gardening.local.coves.dev' as Handle,
  name: 'gardening',
  subscriberCount: 12,
  memberCount: 3,
  postCount: 40,
  createdAt: '2026-10-01T00:00:00Z',
  allowExternalDiscovery: true,
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  const NoopObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', NoopObserver)
  vi.stubGlobal('IntersectionObserver', NoopObserver)
  mockDefaultTimezone('UTC')
  api.getCommunityFeed.mockReset()
  api.getCommunityFeed.mockResolvedValue({ feed: [] })
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountPage(viewer: CommunityViewerState): void {
  const data = {
    sessionExpired: false,
    sessionGeneration: undefined,
    lang: 'en',
    session: null,
    authError: null,
    feed: [],
    cursor: undefined,
    community: { ...community, viewer },
    params: {
      community: community.handle,
      sort: 'hot',
      timeframe: 'all',
      limit: 20,
    },
    virtualList: { itemHeights: [] },
    matchesServerRender: true,
    loadFeed: () => Promise.resolve({ feed: [], cursor: undefined }),
    slots: {},
  } as unknown as CommunityPageData
  mounted = client.mount(CommunityPage, { target, props: { data } })
  client.flushSync()
}

describe('community page ban notice', () => {
  it.each([
    {
      name: 'a banned viewer sees the notice with reason and end date',
      viewer: {
        banned: true,
        banReason: 'Repeated spam',
        banExpiresAt: '2026-12-05T12:00:00.000Z',
      },
      shown: true,
    },
    {
      name: 'a subscribed, unbanned viewer sees no notice',
      viewer: { subscribed: true },
      shown: false,
    },
  ])('B13: $name', ({ viewer, shown }) => {
    mountPage(viewer)

    // The page itself rendered, whichever row this is.
    expect(target.textContent).toContain('gardening')
    const notice = target.querySelector('[data-testid="community-ban-notice"]')
    if (!shown) {
      expect(notice).toBeNull()
      return
    }
    expect(notice, 'Expected the community ban notice').not.toBeNull()
    const text = (notice?.textContent ?? '').replace(/\s+/g, ' ')
    expect(text).toContain('Repeated spam')
    expect(text).toContain('December 5, 2026')
  })

  it('B13: after mount the end date is in the viewer timezone', () => {
    mockDefaultTimezone('America/Los_Angeles')

    mountPage({ banned: true, banExpiresAt: '2026-12-05T02:00:00.000Z' })

    const notice = target.querySelector('[data-testid="community-ban-notice"]')
    expect(notice?.textContent).toContain('December 4, 2026')
  })
})
