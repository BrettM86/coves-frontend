import { describe, expect, it } from 'vitest'
import type {
  ModerationActionView,
  ModerationAdminActionView,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import { groupModlogByDay } from './day-groups'

function entry(actionId: string, createdAt: string): ModerationActionView {
  return {
    ref: { serviceDid: 'did:web:coves.test' as DID, actionId },
    action: 'remove',
    authorityDid: 'did:web:coves.test' as DID,
    scope: { kind: 'instance' },
    origin: 'local',
    createdAt,
  }
}

const options = {
  now: new Date('2026-10-15T20:00:00Z'),
  timeZone: 'UTC',
  locale: 'en-US',
  labels: { today: 'Today', yesterday: 'Yesterday', unknown: 'Unknown date' },
}

describe('groupModlogByDay', () => {
  it('U3: labels Today, Yesterday, a short date, and a date with year, keeping input order', () => {
    const today1 = entry('a1', '2026-10-15T19:00:00Z')
    const today2 = entry('a2', '2026-10-15T00:00:00Z')
    const yesterday = entry('a3', '2026-10-14T23:59:00Z')
    const older1 = entry('a4', '2026-10-12T12:00:00Z')
    const older2 = entry('a5', '2026-10-12T09:00:00Z')
    const lastYear = entry('a6', '2025-10-12T12:00:00Z')

    expect(
      groupModlogByDay(
        [today1, today2, yesterday, older1, older2, lastYear],
        options,
      ),
    ).toEqual([
      { label: 'Today', entries: [today1, today2] },
      { label: 'Yesterday', entries: [yesterday] },
      { label: 'Oct 12', entries: [older1, older2] },
      { label: 'Oct 12, 2025', entries: [lastYear] },
    ])
  })

  it.each([
    { timeZone: 'America/Los_Angeles', expected: 'Yesterday' },
    { timeZone: 'UTC', expected: 'Today' },
  ])(
    'U3: an entry at 06:30Z on the 15th is $expected in $timeZone',
    ({ timeZone, expected }) => {
      const early = entry('a1', '2026-10-15T06:30:00Z')

      expect(groupModlogByDay([early], { ...options, timeZone })).toEqual([
        { label: expected, entries: [early] },
      ])
    },
  )

  it('U3: across New Year the previous day is Yesterday and older days carry the year', () => {
    const newYearsEve = entry('a1', '2025-12-31T20:00:00Z')
    const before = entry('a2', '2025-12-30T20:00:00Z')

    expect(
      groupModlogByDay([newYearsEve, before], {
        ...options,
        now: new Date('2026-01-01T10:00:00Z'),
      }),
    ).toEqual([
      { label: 'Yesterday', entries: [newYearsEve] },
      { label: 'Dec 30, 2025', entries: [before] },
    ])
  })

  it('R1: consecutive entries with an unparseable createdAt form one Unknown date group in input order', () => {
    const today = entry('a1', '2026-10-15T19:00:00Z')
    const bad1 = entry('a2', 'not a date')
    const bad2 = entry('a3', '')
    const older = entry('a4', '2026-10-12T12:00:00Z')

    expect(groupModlogByDay([today, bad1, bad2, older], options)).toEqual([
      { label: 'Today', entries: [today] },
      { label: 'Unknown date', entries: [bad1, bad2] },
      { label: 'Oct 12', entries: [older] },
    ])
  })

  it('U3: groups admin entries by their action time', () => {
    const admin: ModerationAdminActionView = {
      action: entry('adm-1', '2026-10-12T12:00:00Z'),
      actorDid: 'did:plc:mod1' as DID,
    }

    expect(groupModlogByDay([admin], options)).toEqual([
      { label: 'Oct 12', entries: [admin] },
    ])
  })
})
