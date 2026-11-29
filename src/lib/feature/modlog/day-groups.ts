import type {
  ModerationActionView,
  ModerationAdminActionView,
} from '$lib/api/coves/types'

export interface ModlogDayGroup<T> {
  label: string
  entries: T[]
}

export interface ModlogDayGroupOptions {
  now: Date
  timeZone: string
  locale: string
  labels: { today: string; yesterday: string; unknown: string }
}

interface CalendarDay {
  year: number
  month: number
  day: number
}

function calendarDay(date: Date, timeZone: string): CalendarDay {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((entry) => entry.type === type)?.value)
  return { year: part('year'), month: part('month'), day: part('day') }
}

/** Whole days from `from` to `to`, counted on the proleptic calendar. */
function daysBetween(from: CalendarDay, to: CalendarDay): number {
  const millisecondsPerDay = 86_400_000
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) -
      Date.UTC(from.year, from.month - 1, from.day)) /
      millisecondsPerDay,
  )
}

function createdAt(entry: ModerationActionView | ModerationAdminActionView) {
  return 'ref' in entry ? entry.createdAt : entry.action.createdAt
}

const unknownDayKey = 'unknown'

/** Groups consecutive entries by calendar day in `timeZone`, keeping input order. */
export function groupModlogByDay<
  T extends ModerationActionView | ModerationAdminActionView,
>(entries: readonly T[], options: ModlogDayGroupOptions): ModlogDayGroup<T>[] {
  const { now, timeZone, locale, labels } = options
  const today = calendarDay(now, timeZone)
  const shortDate = new Intl.DateTimeFormat(locale, {
    timeZone,
    month: 'short',
    day: 'numeric',
  })
  const dateWithYear = new Intl.DateTimeFormat(locale, {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })

  const groups: ModlogDayGroup<T>[] = []
  let currentKey: string | undefined
  for (const entry of entries) {
    const date = new Date(createdAt(entry))
    if (Number.isNaN(date.getTime())) {
      if (currentKey !== unknownDayKey) {
        groups.push({ label: labels.unknown, entries: [] })
        currentKey = unknownDayKey
      }
      groups[groups.length - 1].entries.push(entry)
      continue
    }
    const day = calendarDay(date, timeZone)
    const key = `${day.year}-${day.month}-${day.day}`
    if (key !== currentKey) {
      const age = daysBetween(day, today)
      const label =
        age === 0
          ? labels.today
          : age === 1
            ? labels.yesterday
            : day.year === today.year
              ? shortDate.format(date)
              : dateWithYear.format(date)
      groups.push({ label, entries: [] })
      currentKey = key
    }
    groups[groups.length - 1].entries.push(entry)
  }
  return groups
}
