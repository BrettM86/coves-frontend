import type { Attachment } from 'svelte/attachments'
import type { LifecycleDocument } from './reporter'

const VISIBLE_FRACTION = 0.5
const DWELL_MILLISECONDS = 1_000
/** 0, 0.05, ... 1: fine enough that tall cards are re-checked as they scroll. */
const THRESHOLDS = Array.from({ length: 21 }, (_, step) => step / 20)

/** At least half of the card is visible, or its visible part fills half the viewport. */
function isOnScreen(entry: IntersectionObserverEntry): boolean {
  if (!entry.isIntersecting) return false
  // intersectionRatio is the visible share of the card's box, the same
  // measure as intersectionRect.height / boundingClientRect.height for a
  // full-width card.
  if (entry.intersectionRatio >= VISIBLE_FRACTION) return true
  const viewportHeight = entry.rootBounds?.height ?? window.innerHeight
  return entry.intersectionRect.height >= viewportHeight * VISIBLE_FRACTION
}

/**
 * Calls `onSeen` once, after the element has been on screen for one
 * continuous second while the document is visible. The element is on screen
 * when at least half of it is visible, or when its visible part fills at
 * least half of the viewport height, so cards taller than twice the viewport
 * can still count.
 */
export function seenAfterDwell(
  onSeen: () => void,
  documentTarget: LifecycleDocument = document,
): Attachment<Element> {
  return (element) => {
    let inView = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const cancel = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
    }
    const stop = () => {
      cancel()
      observer.disconnect()
      documentTarget.removeEventListener('visibilitychange', update)
    }
    function update(): void {
      if (!inView || documentTarget.visibilityState !== 'visible') {
        cancel()
        return
      }
      timer ??= setTimeout(() => {
        stop()
        onSeen()
      }, DWELL_MILLISECONDS)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          inView = isOnScreen(entry)
        }
        update()
      },
      { threshold: THRESHOLDS },
    )
    observer.observe(element)
    documentTarget.addEventListener('visibilitychange', update)

    return stop
  }
}
