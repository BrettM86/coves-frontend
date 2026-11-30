// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component, ComponentProps } from 'svelte'
import type {
  FeedPaginationParams,
  FeedViewPost,
  PostView,
} from '$lib/api/coves/types'
import type { ServerSession } from '$lib/app/state/auth.svelte'

// Wiring tests for seen reporting: the real shared reporter, real dwell
// attachment and real click handling, observed only through a fake global
// fetch. The Post subtree is replaced by a fixture with a post title link.

const navigation = vi.hoisted(() => ({
  goto: vi.fn(async (_destination: string | URL, _options?: unknown) => {}),
}))

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    url: new URL('https://coves.test/?sort=hot'),
    state: {} satisfies App.PageState,
  },
}))
vi.mock('$app/navigation', () => ({ goto: navigation.goto }))
vi.mock('..', async () => ({
  Post: (await import('./FeedNavigationPost.test.svelte')).default,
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
}))

const SEND_INTERACTIONS_URL =
  '/api/proxy/xrpc/social.coves.feed.sendInteractions'
const DISCOVER_HOT_FEED =
  'at://did:web:example.test/social.coves.feed.generator/discover-hot'
const SEEN = 'social.coves.feed.defs#interactionSeen'
const CLICKTHROUGH = 'social.coves.feed.defs#clickthroughItem'

const POST_URI = 'at://did:plc:author/social.coves.community.post/3lpost'
const POST_URL = '/c/gardening.test/post/author.test/3lpost'
const OTHER_POST_URI = 'at://did:plc:author/social.coves.community.post/3lother'

function feedItem(
  uri: string,
  rkey: string,
  feedContext = 'context-1',
  reqId = 'request-1',
): FeedViewPost {
  return {
    post: {
      uri,
      cid: `bafy${rkey}`,
      rkey,
      author: { did: 'did:plc:author', handle: 'author.test' },
      community: {
        did: 'did:plc:community',
        handle: 'gardening.test',
        name: 'Gardening',
      },
      record: { title: 'Keep rosemary thriving' },
    } as unknown as PostView,
    feedContext,
    reqId,
  } as FeedViewPost
}

const viewerSession = {
  authenticated: true,
  activeAccountId: 'did:plc:viewer',
  sessionGeneration: 'viewer-generation-1',
  account: {
    id: 'did:plc:viewer',
    did: 'did:plc:viewer',
    handle: 'viewer.test',
    instance: 'http://localhost:8081',
  },
} as ServerSession

// --- IntersectionObserver double (pattern from VirtualFeed.test.ts) --------

interface ObserverRecord {
  callback: IntersectionObserverCallback
  targets: Element[]
  disconnected: boolean
  instance: IntersectionObserver
}

let observers: ObserverRecord[] = []

class MockIntersectionObserver implements IntersectionObserver {
  readonly root = null
  readonly rootMargin: string
  readonly thresholds: ReadonlyArray<number> = []
  #record: ObserverRecord

  constructor(
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit,
  ) {
    this.rootMargin = options?.rootMargin ?? '0px'
    this.#record = {
      callback,
      targets: [],
      disconnected: false,
      instance: this,
    }
    observers.push(this.#record)
  }

  observe(target: Element): void {
    this.#record.targets.push(target)
  }

  unobserve(target: Element): void {
    this.#record.targets = this.#record.targets.filter((el) => el !== target)
  }

  disconnect(): void {
    this.#record.disconnected = true
    this.#record.targets = []
  }

  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

class MockResizeObserver implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

/** Reports the card for `uri` (or anything inside it) at `ratio` to every observer watching it. */
function showCard(uri: string, ratio: number): void {
  const selector = `[data-post-uri="${uri}"]`
  for (const observer of observers) {
    if (observer.disconnected) continue
    const cardTargets = observer.targets.filter(
      (element) =>
        element.closest(selector) !== null ||
        element.querySelector(selector) !== null,
    )
    if (cardTargets.length === 0) continue
    observer.callback(
      cardTargets.map(
        (element) =>
          ({
            target: element,
            isIntersecting: ratio > 0,
            intersectionRatio: ratio,
          }) as IntersectionObserverEntry,
      ),
      observer.instance,
    )
  }
}

// --- fake backend ----------------------------------------------------------

const fetchMock = vi.fn<typeof fetch>()

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

fetchMock.mockImplementation(async (input) => {
  const url = requestUrl(input)
  if (url.includes('social.coves.feed.describeFeedGenerator')) {
    return Response.json({
      did: 'did:web:example.test',
      feeds: [
        { uri: DISCOVER_HOT_FEED },
        { uri: 'at://did:web:example.test/social.coves.feed.generator/hot' },
      ],
    })
  }
  return Response.json({})
})

interface SentBatch {
  url: string
  method: string | undefined
  body: unknown
}

function sentBatches(): SentBatch[] {
  return fetchMock.mock.calls
    .filter(([input]) => requestUrl(input).includes('sendInteractions'))
    .map(([input, init]) => ({
      url: requestUrl(input),
      method: init?.method,
      body: JSON.parse(String(init?.body)),
    }))
}

// --- harness ---------------------------------------------------------------

let client: typeof import('svelte')
let target: HTMLDivElement
let mountedFeeds: Array<ReturnType<(typeof import('svelte'))['mount']>> = []

beforeEach(async () => {
  vi.useFakeTimers()
  observers = []
  fetchMock.mockClear()
  navigation.goto.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
  vi.stubGlobal('ResizeObserver', MockResizeObserver)
  Object.defineProperty(document, 'visibilityState', {
    value: 'visible',
    configurable: true,
  })
  client = await import('svelte')
  const { profile } = await import('$lib/app/state/auth.svelte')
  profile.syncFromServer(viewerSession)
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  for (const mounted of mountedFeeds) {
    await client.unmount(mounted, { outro: false })
  }
  mountedFeeds = []
  target.remove()
  const { resetSeenReporterForTesting } =
    await import('$lib/feature/feeds/seen/shared-reporter')
  resetSeenReporterForTesting()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const renderers = {
  PostFeed: {
    load: async () => (await import('./PostFeed.svelte')).default,
    props: (posts: FeedViewPost[], seenFeed?: string) => ({ posts, seenFeed }),
  },
  VirtualFeed: {
    load: async () => (await import('./VirtualFeed.svelte')).default,
    props: (posts: FeedViewPost[], seenFeed?: string) => ({
      posts,
      seenFeed,
      params: { sort: 'hot' } satisfies FeedPaginationParams,
    }),
  },
}

async function mountFeed(
  renderer: keyof typeof renderers,
  posts: FeedViewPost[],
  seenFeed?: string,
  into: HTMLElement = target,
): Promise<ReturnType<(typeof import('svelte'))['mount']>> {
  const Feed = (await renderers[renderer].load()) as Component
  const mounted = client.mount(Feed, {
    target: into,
    props: renderers[renderer].props(posts, seenFeed) as ComponentProps<
      typeof Feed
    >,
    intro: false,
  })
  client.flushSync()
  mountedFeeds.push(mounted)
  return mounted
}

function titleLink(uri: string, kind = 'post'): HTMLAnchorElement {
  const link = target.querySelector<HTMLAnchorElement>(
    `[data-post-uri="${uri}"] [data-link="${kind}"]`,
  )
  if (!link) throw new Error(`Missing ${kind} link for ${uri}`)
  return link
}

function press(
  link: HTMLAnchorElement,
  type: 'click' | 'auxclick',
  button: number,
): void {
  // Stop jsdom from attempting a real navigation once the event finishes.
  window.addEventListener(type, (event) => event.preventDefault(), {
    once: true,
  })
  link.dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, button }),
  )
}

async function dwell(uri: string): Promise<void> {
  showCard(uri, 0.6)
  await vi.advanceTimersByTimeAsync(1_000)
}

const seenBody = (uri: string) => ({
  feed: DISCOVER_HOT_FEED,
  interactions: [
    {
      item: uri,
      event: SEEN,
      feedContext: 'context-1',
      reqId: 'request-1',
    },
  ],
})

describe('PostFeed seen reporting', () => {
  it('sends one seen interaction for a card that stayed half visible for a second', async () => {
    await mountFeed('PostFeed', [feedItem(POST_URI, '3lpost')], 'discover-hot')

    await dwell(POST_URI)
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentBatches()).toEqual([
      {
        url: SEND_INTERACTIONS_URL,
        method: 'POST',
        body: seenBody(POST_URI),
      },
    ])
  })

  it.each([
    { name: 'a plain click', type: 'click' as const, button: 0 },
    { name: 'a middle-button auxclick', type: 'auxclick' as const, button: 1 },
  ])(
    'sends a clickthrough for $name on the post title at the next flush',
    async ({ type, button }) => {
      await mountFeed(
        'PostFeed',
        [feedItem(POST_URI, '3lpost')],
        'discover-hot',
      )

      press(titleLink(POST_URI), type, button)
      if (type === 'click') {
        expect(navigation.goto).toHaveBeenCalledTimes(1)
        expect(navigation.goto.mock.calls[0][0]).toBe(POST_URL)
      }
      await vi.advanceTimersByTimeAsync(15_000)

      expect(sentBatches().map((batch) => batch.body)).toEqual([
        {
          feed: DISCOVER_HOT_FEED,
          interactions: [
            {
              item: POST_URI,
              event: CLICKTHROUGH,
              feedContext: 'context-1',
              reqId: 'request-1',
            },
          ],
        },
      ])
    },
  )

  it("reports the second post's own clickthrough with its feedContext and reqId", async () => {
    await mountFeed(
      'PostFeed',
      [
        feedItem(POST_URI, '3lpost', 'context-1', 'request-1'),
        feedItem(OTHER_POST_URI, '3lother', 'context-2', 'request-2'),
      ],
      'discover-hot',
    )

    press(titleLink(OTHER_POST_URI), 'click', 0)
    expect(
      navigation.goto.mock.calls.map(([destination]) => destination),
    ).toEqual(['/c/gardening.test/post/author.test/3lother'])
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentBatches().map((batch) => batch.body)).toEqual([
      {
        feed: DISCOVER_HOT_FEED,
        interactions: [
          {
            item: OTHER_POST_URI,
            event: CLICKTHROUGH,
            feedContext: 'context-2',
            reqId: 'request-2',
          },
        ],
      },
    ])
  })

  it('does not throw from a click on a malformed link and still opens a post link afterwards', async () => {
    await mountFeed('PostFeed', [feedItem(POST_URI, '3lpost')], 'discover-hot')
    const uncaught: unknown[] = []
    const onError = (event: ErrorEvent) => {
      uncaught.push(event.error)
      event.preventDefault()
    }
    window.addEventListener('error', onError)

    try {
      press(titleLink(POST_URI, 'malformed'), 'click', 0)
      press(titleLink(POST_URI), 'click', 0)
    } finally {
      window.removeEventListener('error', onError)
    }

    expect(uncaught).toEqual([])
    expect(
      navigation.goto.mock.calls.map(([destination]) => destination),
    ).toEqual([POST_URL])
  })

  it('reports nothing for a feed rendered without seenFeed', async () => {
    const reportedTarget = document.createElement('div')
    target.appendChild(reportedTarget)
    await mountFeed(
      'PostFeed',
      [feedItem(POST_URI, '3lpost')],
      'discover-hot',
      reportedTarget,
    )
    const unreportedTarget = document.createElement('div')
    target.appendChild(unreportedTarget)
    await mountFeed(
      'PostFeed',
      [feedItem(OTHER_POST_URI, '3lother')],
      undefined,
      unreportedTarget,
    )

    showCard(POST_URI, 0.6)
    showCard(OTHER_POST_URI, 0.6)
    await vi.advanceTimersByTimeAsync(1_000)
    press(titleLink(OTHER_POST_URI), 'auxclick', 1)
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentBatches().map((batch) => batch.body)).toEqual([
      seenBody(POST_URI),
    ])
  })
})

describe('VirtualFeed seen reporting', () => {
  it('sends a seen interaction for a dwelled card', async () => {
    await mountFeed(
      'VirtualFeed',
      [feedItem(POST_URI, '3lpost')],
      'discover-hot',
    )

    await dwell(POST_URI)
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentBatches().map((batch) => batch.body)).toEqual([
      seenBody(POST_URI),
    ])
  })

  it('sends a clickthrough for a plain title click', async () => {
    await mountFeed(
      'VirtualFeed',
      [feedItem(POST_URI, '3lpost')],
      'discover-hot',
    )

    press(titleLink(POST_URI), 'click', 0)
    expect(navigation.goto).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentBatches().map((batch) => batch.body)).toEqual([
      {
        feed: DISCOVER_HOT_FEED,
        interactions: [
          {
            item: POST_URI,
            event: CLICKTHROUGH,
            feedContext: 'context-1',
            reqId: 'request-1',
          },
        ],
      },
    ])
  })
})

describe('seen reporting across feed remounts', () => {
  it('sends an item seen before unmount and does not resend it after remount', async () => {
    const posts = [feedItem(POST_URI, '3lpost')]
    const first = await mountFeed('PostFeed', posts, 'discover-hot')
    await dwell(POST_URI)
    await client.unmount(first, { outro: false })
    mountedFeeds = mountedFeeds.filter((mounted) => mounted !== first)

    await vi.advanceTimersByTimeAsync(15_000)
    expect(sentBatches().map((batch) => batch.body)).toEqual([
      seenBody(POST_URI),
    ])

    await mountFeed('PostFeed', posts, 'discover-hot')
    await dwell(POST_URI)
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentBatches().map((batch) => batch.body)).toEqual([
      seenBody(POST_URI),
    ])
  })
})
