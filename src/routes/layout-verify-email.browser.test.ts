// @vitest-environment jsdom
/**
 * Root layout wiring of the verify-email banner: the layout's session data
 * decides whether the banner shows, and a refreshed session that reports the
 * email verified removes it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServerSession } from '$lib/app/state/auth.svelte'
import {
  alice,
  json,
  session,
  settleWithFakeTimers,
} from '$lib/feature/notification/notification-test-harness'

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
  onNavigate: vi.fn(),
  preloadData: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}))
/** `page.data` reads through `layoutData.read`, which each test makes reactive. */
const layoutData = vi.hoisted(() => ({
  read: (): Record<string, unknown> => ({}),
}))
vi.mock('$app/state', () => ({
  page: {
    url: new URL('http://localhost/'),
    get data() {
      return layoutData.read()
    },
    params: {},
    route: { id: '/' },
    status: 200,
    state: {},
    error: null,
  },
  navigating: { to: null },
  updated: { current: false, check: async () => false },
}))
const svelteClientEntry = async (subpath: string): Promise<unknown> => {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */
    require_.resolve('svelte/package.json').replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)
// Outside this wiring: each makes its own requests or adds its own listeners.
vi.mock('$lib/feature/shell/SessionRecovery.svelte', () => ({
  default: () => {},
}))
vi.mock('$lib/feature/bluesky-import/BlueskyImportOffer.svelte', () => ({
  default: () => {},
}))
vi.mock('$lib/feature/first-sign-in/FirstSignIn.svelte', () => ({
  default: () => {},
}))
vi.mock('$lib/feature/shell/SidebarCommunities.svelte', () => ({
  default: () => {},
}))

let svelte: typeof import('svelte')
let profile: (typeof import('$lib/app/state/auth.svelte'))['profile']
let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let setLayoutData: (data: Record<string, unknown>) => void

/** Alice's session as the layout load returns it, with the given methods. */
function sessionWith(verifiedMethods: string[]): ServerSession {
  const base = session(alice, 'g1')
  if (!base.authenticated) throw new Error('expected an authenticated session')
  return { ...base, account: { ...base.account, verifiedMethods } }
}

function layoutDataWith(verifiedMethods: string[]): Record<string, unknown> {
  return {
    session: sessionWith(verifiedMethods),
    sessionGeneration: 'g1',
    sessionExpired: false,
  }
}

const settle = () =>
  settleWithFakeTimers(svelte, (ms) => vi.advanceTimersByTimeAsync(ms))

const banner = () => target.querySelector('[data-testid="verify-email-banner"]')

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('__VERSION__', 'test')
  // Only the unread count asks the network here; answer it with nothing new.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json(200, { count: 0 })),
  )
  // jsdom has no matchMedia; the layout's theme reads the colour scheme.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    },
  )
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
  svelte = await import('svelte')
  const { SvelteMap } = await import('svelte/reactivity')
  const store = new SvelteMap<'data', Record<string, unknown>>()
  layoutData.read = () => store.get('data') ?? {}
  setLayoutData = (data) => {
    store.set('data', data)
  }
  profile = (await import('$lib/app/state/auth.svelte')).profile
  const { loadTranslations, locale } = await import('$lib/app/state/i18n')
  await loadTranslations('en')
  locale.set('en')
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await svelte.unmount(mounted, { outro: false })
  mounted = undefined
  svelte.flushSync()
  profile.mainEffect()
  target.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('root layout verify-email banner wiring', () => {
  it('shows the banner for an unverified session and removes it once the session reports the email verified', async () => {
    setLayoutData(layoutDataWith([]))
    const Layout = (await import('./+layout.svelte')).default
    mounted = svelte.mount(Layout, { target, intro: false })
    await settle()
    expect(profile.isAuthenticated, 'precondition: alice signed in').toBe(true)

    expect(banner()).not.toBeNull()

    setLayoutData(layoutDataWith(['email']))
    await settle()

    expect(banner()).toBeNull()
  })
})
