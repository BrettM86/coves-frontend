import { describe, expect, it } from 'vitest'
import { formatRelativeDate } from './RelativeDate.svelte'

const NOW = new Date('2026-01-01T12:00:00Z')
const at = (iso: string) => new Date(iso)
const opts: Intl.RelativeTimeFormatOptions = {
  numeric: 'always',
  style: 'long',
}

describe('formatRelativeDate', () => {
  it('renders a past date as elapsed time', () => {
    expect(
      formatRelativeDate(at('2026-01-01T09:00:00Z'), opts, 'en', NOW),
    ).toBe('3 hours ago')
  })

  it('counts only completed minutes in long timestamps', () => {
    expect(
      formatRelativeDate(at('2026-01-01T11:00:01Z'), opts, 'en', NOW),
    ).toBe('59 minutes ago')
  })

  it('renders a future date as time remaining, not "Now"', () => {
    // Regression guard: before the layering refactor this returned "Now".
    expect(
      formatRelativeDate(at('2026-01-01T15:00:00Z'), opts, 'en', NOW),
    ).toBe('in 3 hours')
  })

  it('treats a future date within clock-skew tolerance as "Now"', () => {
    // A server clock a few seconds ahead of the client is ordinary skew.
    const skewed = new Date(NOW.getTime() + 15_000)
    expect(formatRelativeDate(skewed, opts, 'en', NOW)).toBe('Now')
  })

  it('returns "Now" inside the sub-second window', () => {
    expect(
      formatRelativeDate(new Date(NOW.getTime() - 500), opts, 'en', NOW),
    ).toBe('Now')
  })

  it('formats in the given locale and falls back to English', () => {
    const date = at('2026-01-01T09:00:00Z')
    expect(formatRelativeDate(date, opts, 'fr', NOW)).toBe('il y a 3 heures')
    expect(formatRelativeDate(date, opts, undefined, NOW)).toBe('3 hours ago')
  })

  it('renders an absolute date/time when absolute is set', () => {
    const out = formatRelativeDate(
      at('2026-01-01T09:00:00Z'),
      opts,
      'en',
      NOW,
      true,
    )
    expect(out).not.toContain('ago')
    expect(out).toMatch(/2026|26/)
  })

  it('returns "Invalid Date" rather than throwing', () => {
    expect(formatRelativeDate(new Date('nope'), opts, 'en', NOW)).toBe(
      'Invalid Date',
    )
  })
})

describe('narrow timestamps', () => {
  const narrow = { ...opts, style: 'narrow' } as const
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour

  it.each([
    [0, 'now'],
    [4999, 'now'],
    [5000, '5s'],
    [minute - 1, '59s'],
    [minute, '1m'],
    [hour - 1, '59m'],
    [hour, '1h'],
    [day - 1, '23h'],
    [day, '1d'],
    [7 * day, '7d'],
    [30 * day - 1, '29d'],
    [30 * day, '1mo'],
    [60 * day - 1, '1mo'],
    [60 * day, '2mo'],
    [330 * day, '11mo'],
    [360 * day, '11mo'],
    [365 * day - 1, '11mo'],
    [365 * day, '1y'],
    [730 * day - 1, '1y'],
    [730 * day, '2y'],
    [1 - minute, 'now'],
    [-minute, 'in 1m'],
    [1000 - hour, 'in 59m'],
    [-3 * hour, 'in 3h'],
  ] as const)('formats a difference of %i ms as %s', (elapsed, expected) => {
    const date = new Date(NOW.getTime() - elapsed)
    expect(formatRelativeDate(date, narrow, 'en', NOW)).toBe(expected)
  })

  it.each(['ja', 'nl'])('distinguishes minutes and months in %s', (locale) => {
    const minutes = formatRelativeDate(
      new Date(NOW.getTime() - 5 * minute),
      narrow,
      locale,
      NOW,
    )
    const months = formatRelativeDate(
      new Date(NOW.getTime() - 150 * day),
      narrow,
      locale,
      NOW,
    )
    expect(minutes).toContain('5')
    expect(months).toContain('5')
    expect(months).not.toBe(minutes)
  })

  it('uses the compact month label for regional English', () => {
    const date = new Date(NOW.getTime() - 150 * day)
    expect(formatRelativeDate(date, narrow, 'en-US', NOW)).toBe('5mo')
  })

  it('localizes now', () => {
    expect(formatRelativeDate(NOW, narrow, 'de', NOW)).toBe('jetzt')
  })

  it('honors absolute dates inside the future clock-skew window', () => {
    const date = new Date(NOW.getTime() + 15_000)
    const absolute = new Intl.DateTimeFormat('en', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(date)
    expect(formatRelativeDate(date, narrow, 'en', NOW, true)).toBe(absolute)
  })

  it('keeps the absolute date preference for narrow timestamps', () => {
    const date = new Date(NOW.getTime() - hour)
    expect(formatRelativeDate(date, narrow, 'en', NOW, true)).toBe(
      formatRelativeDate(date, opts, 'en', NOW, true),
    )
  })
})
