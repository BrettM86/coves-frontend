import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'

/**
 * Waits between follow-up re-reads after an instance restore. In a community
 * this instance hosts, an instance removal also wrote the community's removal
 * record, and the instance restore deletes it through an outbox attempted
 * after commit and retried by a sweep every two minutes (backend MODERATION.md
 * § Scope), so a re-read taken right away can still show that community
 * removal. These delays cover the first attempt only, not a retry by the
 * sweep.
 */
export const COMMUNITY_RECORD_CATCH_UP_DELAYS_MS = [300, 700, 1500] as const

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function errorName(error: unknown): string {
  if (error instanceof XrpcError) return error.errorName
  return error instanceof Error ? error.name : 'UnknownError'
}

/**
 * Wraps an instance restore's re-read: while the read still shows a community
 * removal, waits and reads again, at most once per delay, and returns the last
 * good read. A failed first read throws; a failed follow-up read stops the
 * loop and returns the read before it, with no further re-reads.
 */
export function rereadWhileCommunityRecordLags<Subject, Item>(
  refresh: (subject: Subject) => Promise<Item>,
  stillRemovedByCommunity: (item: Item) => boolean,
  sleep: (ms: number) => Promise<void> = wait,
): (subject: Subject) => Promise<Item> {
  return async (subject) => {
    let item = await refresh(subject)
    for (const delay of COMMUNITY_RECORD_CATCH_UP_DELAYS_MS) {
      if (!stillRemovedByCommunity(item)) return item
      await sleep(delay)
      try {
        item = await refresh(subject)
      } catch (error) {
        log.warn('Moderation follow-up re-read failed', errorName(error))
        return item
      }
    }
    return item
  }
}
