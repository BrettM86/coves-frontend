// @vitest-environment jsdom
/**
 * The root layout owns the one shared sign-in prompt. A guest who presses a
 * write control anywhere on the page gets that dialog, and its Sign in link
 * brings them back to the same page after OAuth.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { get } from 'svelte/store'
import type {
  AtUri,
  CID,
  PostStats,
  PostViewerState,
} from '$lib/api/coves/types'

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
const appState = vi.hoisted(() => ({
  page: {
    url: new URL('http://localhost/'),
    data: {} as Record<string, unknown>,
    params: {},
    route: { id: '/' },
    status: 200,
    state: {} as { openModals?: string[] },
    error: null,
  },
}))
vi.mock('$app/state', () => ({
  page: appState.page,
  navigating: { to: null },
  updated: { current: false, check: async () => false },
}))
vi.mock('$app/navigation', () => ({
  invalidate: vi.fn(async () => {}),
  invalidateAll: vi.fn(async () => {}),
  goto: vi.fn(),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  onNavigate: vi.fn(),
  preloadData: vi.fn(),
  pushState: (_url: string, next: typeof appState.page.state) =>
    Object.assign(appState.page.state, next),
  replaceState: (_url: string, next: typeof appState.page.state) =>
    Object.assign(appState.page.state, next),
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
vi.mock('svelte/transition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('svelte/transition')>()),
  fly: () => ({ duration: 0 }),
  fade: () => ({ duration: 0 }),
  slide: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))
// Outside this wiring: each makes its own requests or listeners.
vi.mock('$lib/feature/shell/SessionRecovery.svelte', () => ({
  default: () => {},
}))
vi.mock('$lib/feature/bluesky-import/BlueskyImportOffer.svelte', () => ({
  default: () => {},
}))
vi.mock('$lib/feature/shell/SidebarCommunities.svelte', () => ({
  default: () => {},
}))

const fetchSpy = vi.fn<typeof fetch>(
  async () => new Response('{}', { status: 404 }),
)

let svelte: typeof import('svelte')
let profile: (typeof import('$lib/app/state/auth.svelte'))['profile']
let signInPrompt: (typeof import('$lib/feature/auth/sign-in-prompt.svelte'))['signInPrompt']
let toasts: (typeof import('$lib/ui/kit/toast/toasts'))['toasts']
const targets: HTMLDivElement[] = []
const mounts: ReturnType<(typeof import('svelte'))['mount']>[] = []

beforeEach(async () => {
  localStorage.clear()
  vi.stubGlobal('__VERSION__', 'test')
  fetchSpy.mockClear()
  vi.stubGlobal('fetch', fetchSpy)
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
  vi.spyOn(window.history, 'back').mockImplementation(() => {})
  appState.page.url = new URL('http://localhost/')
  appState.page.state = {}
  appState.page.data = { session: null, sessionExpired: false }
  svelte = await import('svelte')
  profile = (await import('$lib/app/state/auth.svelte')).profile
  signInPrompt = (await import('$lib/feature/auth/sign-in-prompt.svelte'))
    .signInPrompt
  signInPrompt.open = false
  toasts = (await import('$lib/ui/kit/toast/toasts')).toasts
  toasts.set([])
  const { loadTranslations, locale } = await import('$lib/app/state/i18n')
  await loadTranslations('en')
  locale.set('en')
})

afterEach(async () => {
  for (const mounted of mounts.splice(0))
    await svelte.unmount(mounted, { outro: false })
  for (const target of targets.splice(0)) target.remove()
  svelte.flushSync()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function mountInto(component: unknown, props: Record<string, unknown> = {}) {
  const target = document.createElement('div')
  document.body.appendChild(target)
  targets.push(target)
  mounts.push(
    svelte.mount(component as Parameters<typeof svelte.mount>[0], {
      target,
      intro: false,
      props,
    }),
  )
  svelte.flushSync()
  return target
}

async function mountLayout(): Promise<void> {
  mountInto((await import('./+layout.svelte')).default)
  expect(profile.isAuthenticated, 'precondition: guest').toBe(false)
}

const dialogs = () => [...document.querySelectorAll('[role="dialog"]')]

describe('root layout sign-in prompt', () => {
  it('mounts exactly one prompt, which the shared state opens', async () => {
    await mountLayout()
    expect(dialogs()).toHaveLength(0)

    signInPrompt.open = true
    svelte.flushSync()

    const open = dialogs()
    expect(open).toHaveLength(1)
    expect(
      open[0].querySelector('a[href^="/login"]')?.getAttribute('href'),
    ).toBe('/login?redirect=%2F')
  })

  it('shows a guest who votes the sign-in dialog that returns to the same page, and sends no vote', async () => {
    appState.page.url = new URL(
      'http://localhost/profile/alice.test?tab=posts#p1',
    )
    await mountLayout()
    const vote = mountInto(
      (await import('$lib/feature/vote/VoteButton.svelte')).default,
      {
        uri: 'at://did:plc:author/social.coves.community.post/p1' as AtUri,
        cid: 'bafypost' as CID,
        stats: { upvotes: 2, downvotes: 0, score: 2, commentCount: 0 },
        viewer: { saved: false },
        emptyStats: {
          upvotes: 0,
          downvotes: 0,
          score: 0,
          commentCount: 0,
        } satisfies PostStats,
        emptyViewer: { saved: false } satisfies PostViewerState,
        variant: 'post',
      },
    )

    vote.querySelector<HTMLButtonElement>('button')?.click()
    svelte.flushSync()
    for (let round = 0; round < 5; round++) await Promise.resolve()
    svelte.flushSync()

    const open = dialogs()
    expect(open).toHaveLength(1)
    expect(
      open[0].querySelector('a[href^="/login"]')?.getAttribute('href'),
    ).toBe('/login?redirect=%2Fprofile%2Falice.test%3Ftab%3Dposts%23p1')
    expect(
      fetchSpy.mock.calls.filter(([input]) =>
        String(input instanceof Request ? input.url : input).includes(
          'social.coves.feed.vote',
        ),
      ),
    ).toEqual([])
    expect(get(toasts)).toEqual([])
  })
})
