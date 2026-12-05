import { describe, expect, it, vi } from 'vitest'
import {
  COMMUNITY_RECORD_CATCH_UP_DELAYS_MS,
  rereadWhileCommunityRecordLags,
} from './community-record-catch-up'

vi.mock('$lib/app/util/log', () => ({
  log: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

type Read = { removedByCommunity: boolean; read: number }

function reads(...removed: boolean[]): {
  refresh: (subject: string) => Promise<Read>
  calls: string[]
} {
  const calls: string[] = []
  let read = 0
  return {
    calls,
    refresh: async (subject) => {
      calls.push(subject)
      const removedByCommunity = removed[read] ?? false
      read += 1
      return { removedByCommunity, read }
    },
  }
}

const stillRemoved = (item: Read): boolean => item.removedByCommunity

describe('rereadWhileCommunityRecordLags', () => {
  it('returns the first read without waiting when the community removal is gone', async () => {
    const { refresh, calls } = reads(false)
    const wait = vi.fn(async (_ms: number) => {})

    const item = await rereadWhileCommunityRecordLags(
      refresh,
      stillRemoved,
      wait,
    )('subject')

    expect(item).toEqual({ removedByCommunity: false, read: 1 })
    expect(calls).toEqual(['subject'])
    expect(wait).not.toHaveBeenCalled()
  })

  it('re-reads after a wait until the community removal is gone', async () => {
    const { refresh, calls } = reads(true, true, false)
    const wait = vi.fn(async (_ms: number) => {})

    const item = await rereadWhileCommunityRecordLags(
      refresh,
      stillRemoved,
      wait,
    )('subject')

    expect(item).toEqual({ removedByCommunity: false, read: 3 })
    expect(calls).toEqual(['subject', 'subject', 'subject'])
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual(
      COMMUNITY_RECORD_CATCH_UP_DELAYS_MS.slice(0, 2),
    )
  })

  it('returns the last read once every wait is spent and the removal stands', async () => {
    const delays = COMMUNITY_RECORD_CATCH_UP_DELAYS_MS.length
    const { refresh, calls } = reads(
      ...Array.from({ length: delays + 2 }, () => true),
    )
    const wait = vi.fn(async (_ms: number) => {})

    const item = await rereadWhileCommunityRecordLags(
      refresh,
      stillRemoved,
      wait,
    )('subject')

    expect(item).toEqual({ removedByCommunity: true, read: delays + 1 })
    expect(calls).toHaveLength(delays + 1)
    expect(wait).toHaveBeenCalledTimes(delays)
  })

  it('keeps the last good read when a follow-up read fails', async () => {
    let read = 0
    const refresh = vi.fn(async (_subject: string): Promise<Read> => {
      read += 1
      if (read === 2) throw new TypeError('network down')
      return { removedByCommunity: true, read }
    })
    const wait = vi.fn(async (_ms: number) => {})

    const item = await rereadWhileCommunityRecordLags(
      refresh,
      stillRemoved,
      wait,
    )('subject')

    expect(item).toEqual({ removedByCommunity: true, read: 1 })
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('lets a failed first read throw', async () => {
    const refresh = vi.fn(async (_subject: string): Promise<Read> => {
      throw new TypeError('network down')
    })

    await expect(
      rereadWhileCommunityRecordLags(refresh, stillRemoved, async () => {})(
        'subject',
      ),
    ).rejects.toThrow('network down')
  })
})
