<script lang="ts" module>
  import { numberFormat, relativeTimeFormat } from './intl'
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  const thresholds = [
    ['year', 365 * day, 'y'],
    ['month', 30 * day, 'mo'],
    ['week', 7 * day, null],
    ['day', day, 'd'],
    ['hour', hour, 'h'],
    ['minute', minute, 'm'],
    ['second', 1000, 's'],
  ] as const

  export function formatRelativeDate(
    date: Date,
    options: Intl.RelativeTimeFormatOptions,
    locale?: string,
    relativeTo?: Date,
    absolute?: boolean,
  ): string {
    try {
      const elapsed = (relativeTo?.getTime() ?? Date.now()) - date.getTime()
      if (!Number.isFinite(elapsed)) return 'Invalid Date'
      const language = locale ?? 'en'
      if (absolute) {
        return new Intl.DateTimeFormat(language, {
          timeStyle: 'short',
          dateStyle: 'short',
        }).format(date)
      }

      // Only compact past timestamps omit the direction. Allow a minute of
      // clock skew without making a freshly published post look scheduled.
      const compact = options.style === 'narrow' && elapsed > -minute
      if (compact && elapsed < 5000) {
        return relativeTimeFormat(language, { numeric: 'auto' }).format(
          0,
          'second',
        )
      }
      if (elapsed < 0 && elapsed > -minute) return 'Now'

      for (const [unit, duration, suffix] of thresholds) {
        if (Math.abs(elapsed) < duration || (compact && suffix === null))
          continue
        if (!compact) {
          return relativeTimeFormat(language, options).format(
            Math.trunc(-elapsed / duration),
            unit,
          )
        }

        // Days 360–364 still belong to the first year.
        const count = Math.floor(elapsed / duration)
        const value = unit === 'month' ? Math.min(count, 11) : count
        if (/^en(-|$)/i.test(language)) return `${value}${suffix}`
        return numberFormat(language, {
          style: 'unit',
          unit,
          // Narrow months and minutes share the same label in e.g. ja and nl.
          unitDisplay: unit === 'month' ? 'short' : 'narrow',
        }).format(value)
      }
      return 'Now'
    } catch {
      return 'Invalid Date'
    }
  }
</script>

<script lang="ts">
  const toLocaleDateString = (date: Date): string => {
    try {
      return date.toLocaleString()
    } catch {
      return 'Invalid Date'
    }
  }

  interface Props {
    date: Date
    relativeTo?: Date | undefined
    options?: Intl.RelativeTimeFormatOptions
    /** BCP 47 tag used for formatting; defaults to English. */
    locale?: string
    /** Render an absolute date/time instead of elapsed time. */
    absolute?: boolean
    style?: string
    class?: string
  }

  let {
    date,
    relativeTo = undefined,
    options = {
      numeric: 'always',
      style: 'narrow',
    },
    locale = undefined,
    absolute = false,
    style = '',
    class: clazz = '',
  }: Props = $props()

  let dateTime = $derived(toLocaleDateString(date))
</script>

<time datetime={dateTime} title={dateTime} class={clazz} {style}>
  {formatRelativeDate(date, options, locale, relativeTo, absolute)}
</time>
