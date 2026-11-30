import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DID } from '$lib/types/atproto'
import {
  SeenReporter,
  sendInteractions,
  type LifecycleDocument,
  type SeenInteraction,
  type SendInteractions,
} from './reporter'

const SEEN = 'social.coves.feed.defs#interactionSeen'
const CLICKTHROUGH = 'social.coves.feed.defs#clickthroughItem'
const DISCOVER_HOT_FEED =
  'at://did:web:example.test/social.coves.feed.generator/discover-hot'
const HOT_FEED = 'at://did:web:example.test/social.coves.feed.generator/hot'
const VIEWER_A = 'did:plc:viewera' as DID
const VIEWER_B = 'did:plc:viewerb' as DID

const FEEDS: Record<string, string> = {
  'discover-hot': DISCOVER_HOT_FEED,
  hot: HOT_FEED,
}

function postUri(index: number): string {
  return `at://did:plc:author/social.coves.community.post/post${index}`
}

interface Harness {
  reporter: SeenReporter
  send: ReturnType<typeof vi.fn<SendInteractions>>
  setViewer(viewer: DID | undefined): void
}

function createHarness(
  options: {
    resolveFeed?: (recordKey: string) => Promise<string | undefined>
    send?: SendInteractions
  } = {},
): Harness {
  let viewer: DID | undefined = VIEWER_A
  const send = vi.fn<SendInteractions>(
    options.send ?? (() => Promise.resolve()),
  )
  const reporter = new SeenReporter({
    send,
    resolveFeed:
      options.resolveFeed ?? ((recordKey) => Promise.resolve(FEEDS[recordKey])),
    viewer: () => viewer,
  })
  return {
    reporter,
    send,
    setViewer(next) {
      viewer = next
    },
  }
}

/** The interactions of every send, keyed by feed at-uri. */
function sentByFeed(send: Harness['send']): Array<[string, SeenInteraction[]]> {
  return send.mock.calls.map(([feed, interactions]) => [feed, interactions])
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('SeenReporter batching', () => {
  it('holds 19 seen items until the 15 second flush, then sends them in one request', async () => {
    const { reporter, send } = createHarness()
    for (let index = 0; index < 19; index++) {
      reporter.seen('discover-hot', { uri: postUri(index) })
    }

    await vi.advanceTimersByTimeAsync(14_999)
    expect(send).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(send).toHaveBeenCalledTimes(1)
    const [feed, interactions] = send.mock.calls[0]
    expect(feed).toBe(DISCOVER_HOT_FEED)
    expect(interactions.map((interaction) => interaction.item)).toEqual(
      Array.from({ length: 19 }, (_, index) => postUri(index)),
    )
  })

  it('sends immediately when the 20th item is queued', async () => {
    const { reporter, send } = createHarness()
    for (let index = 0; index < 20; index++) {
      reporter.seen('discover-hot', { uri: postUri(index) })
    }

    await vi.advanceTimersByTimeAsync(0)

    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][1]).toHaveLength(20)
  })

  it('builds seen and clickthrough interactions with feedContext and reqId only when present', async () => {
    const { reporter, send } = createHarness()
    reporter.seen('discover-hot', {
      uri: postUri(1),
      feedContext: 'context-1',
      reqId: 'request-1',
    })
    reporter.seen('discover-hot', { uri: postUri(2) })
    reporter.clickthrough('discover-hot', {
      uri: postUri(1),
      feedContext: 'context-1',
      reqId: 'request-1',
    })

    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentByFeed(send)).toEqual([
      [
        DISCOVER_HOT_FEED,
        [
          {
            item: postUri(1),
            event: SEEN,
            feedContext: 'context-1',
            reqId: 'request-1',
          },
          { item: postUri(2), event: SEEN },
          {
            item: postUri(1),
            event: CLICKTHROUGH,
            feedContext: 'context-1',
            reqId: 'request-1',
          },
        ],
      ],
    ])
    const bare = send.mock.calls[0][1][1]
    expect(Object.keys(bare).sort()).toEqual(['event', 'item'])
  })

  it.each<[string, 'seen' | 'clickthrough', string]>([
    ['seen', 'seen', SEEN],
    ['clickthrough', 'clickthrough', CLICKTHROUGH],
  ])(
    'never re-sends a duplicate %s event in the session, even after a flush',
    async (_name, method, event) => {
      const { reporter, send } = createHarness()
      reporter[method]('discover-hot', { uri: postUri(1) })
      reporter[method]('discover-hot', { uri: postUri(1) })
      await vi.advanceTimersByTimeAsync(15_000)

      reporter[method]('discover-hot', { uri: postUri(1) })
      await vi.advanceTimersByTimeAsync(30_000)

      expect(sentByFeed(send)).toEqual([
        [DISCOVER_HOT_FEED, [{ item: postUri(1), event }]],
      ])
    },
  )

  it('sends separate requests for items from different feeds', async () => {
    const { reporter, send } = createHarness()
    reporter.seen('discover-hot', { uri: postUri(1) })
    reporter.seen('hot', { uri: postUri(2) })
    reporter.seen('discover-hot', { uri: postUri(3) })

    await vi.advanceTimersByTimeAsync(15_000)

    expect(
      sentByFeed(send).sort(([left], [right]) => left.localeCompare(right)),
    ).toEqual([
      [
        DISCOVER_HOT_FEED,
        [
          { item: postUri(1), event: SEEN },
          { item: postUri(3), event: SEEN },
        ],
      ],
      [HOT_FEED, [{ item: postUri(2), event: SEEN }]],
    ])
  })

  it('reports the same post in two feeds once per feed', async () => {
    const { reporter, send } = createHarness()
    reporter.seen('discover-hot', { uri: postUri(1) })
    reporter.seen('hot', { uri: postUri(1) })

    await vi.advanceTimersByTimeAsync(15_000)

    expect(
      sentByFeed(send).sort(([left], [right]) => left.localeCompare(right)),
    ).toEqual([
      [DISCOVER_HOT_FEED, [{ item: postUri(1), event: SEEN }]],
      [HOT_FEED, [{ item: postUri(1), event: SEEN }]],
    ])
  })

  it('sends no request at the 15 second mark when nothing is queued', async () => {
    const { reporter, send } = createHarness()
    reporter.seen('discover-hot', { uri: postUri(1) })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(send).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(45_000)

    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('SeenReporter guards', () => {
  it('sends nothing for a signed-out viewer', async () => {
    const { reporter, send, setViewer } = createHarness()
    setViewer(undefined)
    reporter.seen('discover-hot', { uri: postUri(1) })
    reporter.clickthrough('discover-hot', { uri: postUri(1) })

    await vi.advanceTimersByTimeAsync(15_000)
    setViewer(VIEWER_A)
    reporter.seen('discover-hot', { uri: postUri(2) })
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentByFeed(send)).toEqual([
      [DISCOVER_HOT_FEED, [{ item: postUri(2), event: SEEN }]],
    ])
  })

  it("drops the previous viewer's pending items when the viewer changes", async () => {
    const { reporter, send, setViewer } = createHarness()
    reporter.seen('discover-hot', { uri: postUri(1) })
    setViewer(VIEWER_B)
    reporter.seen('discover-hot', { uri: postUri(2) })

    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentByFeed(send)).toEqual([
      [DISCOVER_HOT_FEED, [{ item: postUri(2), event: SEEN }]],
    ])
  })

  it("does not send the previous viewer's items when the viewer changes before the flush", async () => {
    const { reporter, send, setViewer } = createHarness()
    reporter.seen('discover-hot', { uri: postUri(1) })
    setViewer(VIEWER_B)

    await vi.advanceTimersByTimeAsync(15_000)
    reporter.seen('discover-hot', { uri: postUri(2) })
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentByFeed(send)).toEqual([
      [DISCOVER_HOT_FEED, [{ item: postUri(2), event: SEEN }]],
    ])
  })

  it('resets deduplication for a new viewer', async () => {
    const { reporter, send, setViewer } = createHarness()
    reporter.seen('discover-hot', { uri: postUri(1) })
    await vi.advanceTimersByTimeAsync(15_000)

    setViewer(VIEWER_B)
    reporter.seen('discover-hot', { uri: postUri(1) })
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentByFeed(send)).toEqual([
      [DISCOVER_HOT_FEED, [{ item: postUri(1), event: SEEN }]],
      [DISCOVER_HOT_FEED, [{ item: postUri(1), event: SEEN }]],
    ])
  })

  it.each<[string, DID | undefined]>([
    ['another viewer', VIEWER_B],
    ['signed out', undefined],
  ])(
    "does not send the previous viewer's items when the viewer becomes %s while the feed is resolving",
    async (_name, nextViewer) => {
      let releaseResolve: (uri: string | undefined) => void = () => {}
      let holdResolve = true
      const { reporter, send, setViewer } = createHarness({
        resolveFeed: (recordKey) =>
          holdResolve
            ? new Promise((resolve) => {
                releaseResolve = resolve
              })
            : Promise.resolve(FEEDS[recordKey]),
      })
      reporter.seen('discover-hot', { uri: postUri(1) })
      await vi.advanceTimersByTimeAsync(15_000)

      setViewer(nextViewer)
      holdResolve = false
      releaseResolve(DISCOVER_HOT_FEED)
      await vi.advanceTimersByTimeAsync(0)
      setViewer(VIEWER_B)
      reporter.seen('discover-hot', { uri: postUri(2) })
      await vi.advanceTimersByTimeAsync(15_000)

      expect(sentByFeed(send)).toEqual([
        [DISCOVER_HOT_FEED, [{ item: postUri(2), event: SEEN }]],
      ])
    },
  )

  it('sends an item again after its viewer signs out before the flush and signs back in', async () => {
    const { reporter, send, setViewer } = createHarness()
    reporter.seen('discover-hot', { uri: postUri(1) })
    setViewer(undefined)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(send).not.toHaveBeenCalled()

    setViewer(VIEWER_A)
    reporter.seen('discover-hot', { uri: postUri(1) })
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentByFeed(send)).toEqual([
      [DISCOVER_HOT_FEED, [{ item: postUri(1), event: SEEN }]],
    ])
  })

  it('swallows a rejected send and does not retry the items', async () => {
    const { reporter, send } = createHarness({
      send: () => Promise.reject(new TypeError('Failed to fetch')),
    })
    reporter.seen('discover-hot', { uri: postUri(1) })

    await vi.advanceTimersByTimeAsync(15_000)
    await expect(reporter.flush({ keepalive: false })).resolves.toBeUndefined()
    await vi.advanceTimersByTimeAsync(30_000)

    expect(send).toHaveBeenCalledTimes(1)
  })

  it('drops items for a feed that does not resolve and still sends the others', async () => {
    const { reporter, send } = createHarness()
    reporter.seen('comments-hot', { uri: postUri(1) })
    reporter.seen('hot', { uri: postUri(2) })

    await vi.advanceTimersByTimeAsync(15_000)
    await vi.advanceTimersByTimeAsync(15_000)

    expect(sentByFeed(send)).toEqual([
      [HOT_FEED, [{ item: postUri(2), event: SEEN }]],
    ])
  })
})

describe('SeenReporter background flush', () => {
  function lifecycleTargets() {
    const windowTarget = new EventTarget()
    let visibilityState: DocumentVisibilityState = 'visible'
    const documentTarget: LifecycleDocument = Object.defineProperty(
      new EventTarget(),
      'visibilityState',
      { get: () => visibilityState },
    ) as LifecycleDocument
    return {
      windowTarget,
      documentTarget,
      setVisibility(next: DocumentVisibilityState) {
        visibilityState = next
        documentTarget.dispatchEvent(new Event('visibilitychange'))
      },
    }
  }

  it.each<[string, (targets: ReturnType<typeof lifecycleTargets>) => void]>([
    [
      'the document becomes hidden',
      (targets) => targets.setVisibility('hidden'),
    ],
    [
      'the window fires pagehide',
      (targets) => targets.windowTarget.dispatchEvent(new Event('pagehide')),
    ],
  ])(
    'flushes pending items with keepalive when %s',
    async (_name, background) => {
      const { reporter, send } = createHarness()
      const targets = lifecycleTargets()
      reporter.installLifecycle(targets.windowTarget, targets.documentTarget)
      reporter.seen('discover-hot', { uri: postUri(1) })

      background(targets)
      await vi.advanceTimersByTimeAsync(0)

      expect(send.mock.calls).toEqual([
        [
          DISCOVER_HOT_FEED,
          [{ item: postUri(1), event: SEEN }],
          { keepalive: true },
        ],
      ])
    },
  )

  /**
   * A resolver shaped like the real one: the first resolve starts a describe
   * request that stays in flight until `settle`, and later resolves answer
   * from the settled result. `settle` does nothing when no request started.
   */
  function describeOnceResolver() {
    let state: 'idle' | 'in flight' | 'settled' = 'idle'
    const waiting: Array<() => void> = []
    return {
      resolveFeed(recordKey: string): Promise<string | undefined> {
        if (state === 'settled') return Promise.resolve(FEEDS[recordKey])
        state = 'in flight'
        return new Promise((resolve) => {
          waiting.push(() => resolve(FEEDS[recordKey]))
        })
      },
      settle() {
        if (state !== 'in flight') return
        state = 'settled'
        for (const release of waiting.splice(0)) release()
      },
    }
  }

  it.each<[string, (targets: ReturnType<typeof lifecycleTargets>) => void]>([
    [
      'the document becomes hidden',
      (targets) => targets.setVisibility('hidden'),
    ],
    [
      'the window fires pagehide',
      (targets) => targets.windowTarget.dispatchEvent(new Event('pagehide')),
    ],
  ])(
    'sends with keepalive within a microtask when %s, for an item queued before its feed was ever resolved',
    async (_name, background) => {
      const resolver = describeOnceResolver()
      const { reporter, send } = createHarness({
        resolveFeed: (recordKey) => resolver.resolveFeed(recordKey),
      })
      const targets = lifecycleTargets()
      reporter.installLifecycle(targets.windowTarget, targets.documentTarget)
      reporter.seen('discover-hot', { uri: postUri(1) })
      resolver.settle()
      await vi.advanceTimersByTimeAsync(0)

      background(targets)
      await Promise.resolve()

      expect(send.mock.calls).toEqual([
        [
          DISCOVER_HOT_FEED,
          [{ item: postUri(1), event: SEEN }],
          { keepalive: true },
        ],
      ])
    },
  )

  it('flushes without keepalive at the 15 second mark', async () => {
    const { reporter, send } = createHarness()
    const targets = lifecycleTargets()
    reporter.installLifecycle(targets.windowTarget, targets.documentTarget)
    reporter.seen('discover-hot', { uri: postUri(1) })

    await vi.advanceTimersByTimeAsync(15_000)

    expect(send.mock.calls).toEqual([
      [
        DISCOVER_HOT_FEED,
        [{ item: postUri(1), event: SEEN }],
        { keepalive: false },
      ],
    ])
  })
})

describe('sendInteractions', () => {
  const interactions: SeenInteraction[] = [
    {
      item: postUri(1),
      event: SEEN,
      feedContext: 'context-1',
      reqId: 'request-1',
    },
  ]

  it.each([true, false])(
    'POSTs the feed and interactions through the proxy with keepalive %s',
    async (keepalive) => {
      const fetchFn = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 200 }))

      await sendInteractions(fetchFn, DISCOVER_HOT_FEED, interactions, {
        keepalive,
      })

      expect(fetchFn).toHaveBeenCalledTimes(1)
      const [url, init] = fetchFn.mock.calls[0]
      expect(String(url)).toBe(
        '/api/proxy/xrpc/social.coves.feed.sendInteractions',
      )
      expect(init).toMatchObject({
        method: 'POST',
        credentials: 'include',
        keepalive,
      })
      expect(new Headers(init?.headers).get('Content-Type')).toBe(
        'application/json',
      )
      expect(JSON.parse(String(init?.body))).toEqual({
        feed: DISCOVER_HOT_FEED,
        interactions: [
          {
            item: postUri(1),
            event: SEEN,
            feedContext: 'context-1',
            reqId: 'request-1',
          },
        ],
      })
    },
  )

  it.each<[string, () => Promise<Response>]>([
    [
      'a network failure',
      () => Promise.reject(new TypeError('Failed to fetch')),
    ],
    [
      'a 500 response',
      () => Promise.resolve(new Response(null, { status: 500 })),
    ],
  ])('resolves without throwing after %s', async (_name, failure) => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(failure)

    await expect(
      sendInteractions(fetchFn, DISCOVER_HOT_FEED, interactions, {
        keepalive: false,
      }),
    ).resolves.toBeUndefined()
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })
})
