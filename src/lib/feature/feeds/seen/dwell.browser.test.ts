// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seenAfterDwell } from './dwell'

// --- IntersectionObserver double (pattern from VirtualFeed.test.ts) --------

interface ObserverRecord {
  callback: IntersectionObserverCallback
  options?: IntersectionObserverInit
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
      options,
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

const liveObserversOf = (element: Element): ObserverRecord[] =>
  observers.filter(
    (observer) => !observer.disconnected && observer.targets.includes(element),
  )

interface Geometry {
  cardHeight: number
  viewportHeight: number
}

/** A 400px card in an 800px viewport: only the half-of-the-card rule can apply. */
const SHORT_CARD: Geometry = { cardHeight: 400, viewportHeight: 800 }
/** A 2000px card in an 800px viewport: it can never be half visible. */
const TALL_CARD: Geometry = { cardHeight: 2000, viewportHeight: 800 }

const rectangle = (top: number, height: number): DOMRectReadOnly => ({
  x: 0,
  y: top,
  top,
  left: 0,
  width: 600,
  height,
  right: 600,
  bottom: top + height,
  toJSON: () => ({}),
})

/** The card entering from the bottom edge with `intersectionRatio` of it in view. */
function entryFor(
  element: Element,
  intersectionRatio: number,
  { cardHeight, viewportHeight }: Geometry,
): IntersectionObserverEntry {
  const visibleHeight = intersectionRatio * cardHeight
  const top = viewportHeight - visibleHeight
  return {
    target: element,
    time: 0,
    isIntersecting: intersectionRatio > 0,
    intersectionRatio,
    boundingClientRect: rectangle(top, cardHeight),
    intersectionRect: rectangle(top, visibleHeight),
    rootBounds: rectangle(0, viewportHeight),
  }
}

/** Deliver an intersection change for `element`, as the browser would. */
function intersect(
  element: Element,
  intersectionRatio: number,
  geometry: Geometry = SHORT_CARD,
): void {
  const watching = liveObserversOf(element)
  if (watching.length === 0) throw new Error('element is not being observed')
  for (const observer of watching) {
    observer.callback(
      [entryFor(element, intersectionRatio, geometry)],
      observer.instance,
    )
  }
}

const thresholdsOf = (observer: ObserverRecord): number[] => {
  const threshold = observer.options?.threshold ?? 0
  return Array.isArray(threshold) ? threshold : [threshold]
}

/** Which side of each configured threshold the ratio sits on. */
const thresholdPosition = (
  observer: ObserverRecord,
  intersectionRatio: number,
): string =>
  thresholdsOf(observer)
    .map((threshold) =>
      threshold === 0 ? intersectionRatio > 0 : intersectionRatio >= threshold,
    )
    .join()

const lastDelivered = new Map<ObserverRecord, number>()

/**
 * Move `element` to `intersectionRatio` the way a real browser reports it:
 * an entry on first observation, then only when a configured threshold is
 * crossed. Movement between thresholds is invisible to the observer.
 */
function scrollTo(
  element: Element,
  intersectionRatio: number,
  geometry: Geometry,
): void {
  const watching = liveObserversOf(element)
  if (watching.length === 0) throw new Error('element is not being observed')
  for (const observer of watching) {
    const previous = lastDelivered.get(observer)
    const crossed =
      previous === undefined ||
      thresholdPosition(observer, previous) !==
        thresholdPosition(observer, intersectionRatio)
    if (!crossed) continue
    lastDelivered.set(observer, intersectionRatio)
    observer.callback(
      [entryFor(element, intersectionRatio, geometry)],
      observer.instance,
    )
  }
}

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible'

  setVisibility(state: DocumentVisibilityState): void {
    this.visibilityState = state
    this.dispatchEvent(new Event('visibilitychange'))
  }
}

let element: HTMLElement
let fakeDocument: FakeDocument
let onSeen: ReturnType<typeof vi.fn<() => void>>
let cleanup: void | (() => void)

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
  observers = []
  lastDelivered.clear()
  element = document.createElement('li')
  document.body.appendChild(element)
  fakeDocument = new FakeDocument()
  onSeen = vi.fn<() => void>()
  cleanup = seenAfterDwell(onSeen, fakeDocument)(element)
})

afterEach(() => {
  if (typeof cleanup === 'function') cleanup()
  element.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('seenAfterDwell', () => {
  it('reports a card held at half visibility for one second, once', () => {
    intersect(element, 0.5)

    vi.advanceTimersByTime(999)
    expect(onSeen).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(onSeen).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(5_000)
    expect(onSeen).toHaveBeenCalledTimes(1)
  })

  it('never reports a card held just under half visibility', () => {
    intersect(element, 0.49)

    vi.advanceTimersByTime(2_000)

    expect(onSeen).not.toHaveBeenCalled()
  })

  it('does not report a card that leaves at 999 ms', () => {
    intersect(element, 0.8)
    vi.advanceTimersByTime(999)
    intersect(element, 0)

    vi.advanceTimersByTime(2_000)

    expect(onSeen).not.toHaveBeenCalled()
  })

  it('needs a fresh full second after the card re-enters', () => {
    intersect(element, 0.8)
    vi.advanceTimersByTime(600)
    intersect(element, 0.2)
    vi.advanceTimersByTime(100)
    intersect(element, 0.8)

    vi.advanceTimersByTime(999)
    expect(onSeen).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(onSeen).toHaveBeenCalledTimes(1)
  })

  it('does not count time while the document is hidden, and restarts the second when visible again', () => {
    intersect(element, 0.8)
    vi.advanceTimersByTime(900)
    fakeDocument.setVisibility('hidden')

    vi.advanceTimersByTime(2_000)
    expect(onSeen).not.toHaveBeenCalled()

    fakeDocument.setVisibility('visible')
    vi.advanceTimersByTime(999)
    expect(onSeen).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(onSeen).toHaveBeenCalledTimes(1)
  })

  it('stops observing and cancels a pending dwell on cleanup', () => {
    intersect(element, 0.8)
    vi.advanceTimersByTime(500)
    expect(liveObserversOf(element)).not.toHaveLength(0)

    if (typeof cleanup === 'function') cleanup()
    cleanup = undefined

    expect(liveObserversOf(element)).toHaveLength(0)
    vi.advanceTimersByTime(2_000)
    expect(onSeen).not.toHaveBeenCalled()
  })

  it('reports a card twice the viewport height whose visible part fills half the viewport for one second', () => {
    intersect(element, 0.2, TALL_CARD)

    vi.advanceTimersByTime(999)
    expect(onSeen).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(onSeen).toHaveBeenCalledTimes(1)
  })

  it('never reports a tall card whose visible part is just under half the viewport', () => {
    intersect(element, 0.1995, TALL_CARD)

    vi.advanceTimersByTime(2_000)

    expect(onSeen).not.toHaveBeenCalled()
  })

  it('notices a tall card scrolling from 100px to 450px visible', () => {
    scrollTo(element, 0.05, TALL_CARD)
    scrollTo(element, 0.225, TALL_CARD)

    vi.advanceTimersByTime(1_000)

    expect(onSeen).toHaveBeenCalledTimes(1)
  })

  it('reports an element at most once across repeated dwells', () => {
    intersect(element, 0.8)
    vi.advanceTimersByTime(1_000)
    expect(onSeen).toHaveBeenCalledTimes(1)

    const stillWatching = liveObserversOf(element).length > 0
    if (stillWatching) {
      intersect(element, 0)
      intersect(element, 0.8)
    }
    vi.advanceTimersByTime(3_000)

    expect(onSeen).toHaveBeenCalledTimes(1)
  })
})
