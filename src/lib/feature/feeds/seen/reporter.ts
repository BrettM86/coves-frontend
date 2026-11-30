import { log } from '$lib/app/util/log'
import type { DID } from '$lib/types/atproto'

export interface SeenInteraction {
  item: string
  event: string
  feedContext?: string
  reqId?: string
}

export interface SeenFeedItem {
  uri: string
  feedContext?: string
  reqId?: string
}

export interface SendOptions {
  keepalive: boolean
}

export type SendInteractions = (
  feedUri: string,
  interactions: SeenInteraction[],
  options: SendOptions,
) => Promise<void>

export interface SeenReporterOptions {
  send: SendInteractions
  resolveFeed: (recordKey: string) => Promise<string | undefined>
  viewer: () => DID | undefined
}

export interface LifecycleDocument extends EventTarget {
  readonly visibilityState: DocumentVisibilityState
}

const SEND_INTERACTIONS_PATH =
  '/api/proxy/xrpc/social.coves.feed.sendInteractions'
const SEEN_EVENT = 'social.coves.feed.defs#interactionSeen'
const CLICKTHROUGH_EVENT = 'social.coves.feed.defs#clickthroughItem'
const FLUSH_INTERVAL_MILLISECONDS = 15_000
// Keeps a keepalive flush well under the browser's 64 KiB in-flight keepalive body budget.
const FLUSH_THRESHOLD = 20

/**
 * POSTs one feed's interactions through the session proxy. Best effort: a
 * failed send is logged and dropped, never thrown.
 */
export async function sendInteractions(
  fetchFn: typeof fetch,
  feedUri: string,
  interactions: SeenInteraction[],
  options: SendOptions,
): Promise<void> {
  try {
    const response = await fetchFn(SEND_INTERACTIONS_PATH, {
      method: 'POST',
      credentials: 'include',
      keepalive: options.keepalive,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feed: feedUri, interactions }),
    })
    if (!response.ok) {
      log.warn('Feed interactions were not recorded', undefined, {
        status: response.status,
      })
    }
  } catch (error) {
    log.warn('Feed interactions request failed', error)
  }
}

/**
 * Queues seen and clickthrough interactions for the signed-in viewer and sends
 * them per feed every 15 seconds, at 20 queued items, or when the page goes to
 * the background. Each (feed, post, event) is sent at most once per viewer.
 * Pending items and deduplication belong to one viewer and are dropped when
 * the viewer changes.
 */
export class SeenReporter {
  #options: SeenReporterOptions
  #owner: DID | undefined
  #pending = new Map<string, SeenInteraction[]>()
  #pendingCount = 0
  #reported = new Set<string>()
  #timer: ReturnType<typeof setTimeout> | undefined

  constructor(options: SeenReporterOptions) {
    this.#options = options
  }

  seen(recordKey: string, item: SeenFeedItem): void {
    this.#enqueue(recordKey, item, SEEN_EVENT)
  }

  clickthrough(recordKey: string, item: SeenFeedItem): void {
    this.#enqueue(recordKey, item, CLICKTHROUGH_EVENT)
  }

  async flush(options: SendOptions): Promise<void> {
    this.#cancelTimer()
    const owner = this.#owner
    const batches = this.#pending
    this.#pending = new Map()
    this.#pendingCount = 0
    if (!owner) return
    if (this.#options.viewer() !== owner) {
      // Start the next viewer, or the same one signing back in, fresh.
      this.#owner = undefined
      this.#reported.clear()
      return
    }

    await Promise.all(
      Array.from(batches, ([recordKey, interactions]) =>
        this.#sendBatch(owner, recordKey, interactions, options),
      ),
    )
  }

  /** Flushes with keepalive when the tab is hidden or the page is hidden. Returns an uninstall function. */
  installLifecycle(
    windowTarget: EventTarget,
    documentTarget: LifecycleDocument,
  ): () => void {
    const flushInBackground = () => void this.flush({ keepalive: true })
    const onVisibilityChange = () => {
      if (documentTarget.visibilityState === 'hidden') flushInBackground()
    }
    documentTarget.addEventListener('visibilitychange', onVisibilityChange)
    windowTarget.addEventListener('pagehide', flushInBackground)
    return () => {
      documentTarget.removeEventListener('visibilitychange', onVisibilityChange)
      windowTarget.removeEventListener('pagehide', flushInBackground)
    }
  }

  /** Cancels the pending flush timer and drops everything queued. */
  dispose(): void {
    this.#cancelTimer()
    this.#pending.clear()
    this.#pendingCount = 0
  }

  #enqueue(recordKey: string, item: SeenFeedItem, event: string): void {
    const viewer = this.#options.viewer()
    if (!viewer) return
    if (viewer !== this.#owner) {
      this.#owner = viewer
      this.#pending = new Map()
      this.#pendingCount = 0
      this.#reported.clear()
    }

    const dedupeKey = JSON.stringify([recordKey, item.uri, event])
    if (this.#reported.has(dedupeKey)) return
    this.#reported.add(dedupeKey)

    const interaction: SeenInteraction = { item: item.uri, event }
    if (item.feedContext !== undefined)
      interaction.feedContext = item.feedContext
    if (item.reqId !== undefined) interaction.reqId = item.reqId

    const queue = this.#pending.get(recordKey)
    if (queue) queue.push(interaction)
    else {
      this.#pending.set(recordKey, [interaction])
      // Resolve the feed now, so a background flush can send without waiting on the network.
      void this.#options.resolveFeed(recordKey).catch(() => undefined)
    }
    this.#pendingCount++

    if (this.#pendingCount >= FLUSH_THRESHOLD) {
      void this.flush({ keepalive: false })
    } else {
      this.#timer ??= setTimeout(() => {
        this.#timer = undefined
        void this.flush({ keepalive: false })
      }, FLUSH_INTERVAL_MILLISECONDS)
    }
  }

  async #sendBatch(
    owner: DID,
    recordKey: string,
    interactions: SeenInteraction[],
    options: SendOptions,
  ): Promise<void> {
    try {
      const feedUri = await this.#options.resolveFeed(recordKey)
      // The viewer may have changed while the feed was resolving.
      if (!feedUri || this.#options.viewer() !== owner) return
      await this.#options.send(feedUri, interactions, options)
    } catch (error) {
      log.warn('Feed interactions were dropped', error)
    }
  }

  #cancelTimer(): void {
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
  }
}
