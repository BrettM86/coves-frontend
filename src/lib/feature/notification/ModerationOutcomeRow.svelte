<script lang="ts">
  import { locale, t } from '$lib/app/state/i18n'
  import { settings } from '$lib/app/state/settings.svelte'
  import { isWebUrl } from '$lib/app/util/url'
  import AppealDialog from '$lib/feature/moderation/AppealDialog.svelte'
  import { Button } from '$lib/ui/kit'
  import { Flag, Icon } from '$lib/ui/kit/icon'
  import { formatRelativeDate } from '$lib/ui/util/RelativeDate.svelte'
  import {
    isSensitiveRow,
    moderationOutcomeKey,
    notificationHref,
    notificationIdentity,
    notificationLinkName,
    subjectText,
    type ModerationOutcomeNotificationRow,
  } from './rows'
  import SensitiveRowBanner from './SensitiveRowBanner.svelte'
  import { usableDate } from './timestamp'

  interface Props {
    row: ModerationOutcomeNotificationRow
    /** Whether the viewer chose to show this row's sensitive content. */
    revealed: boolean
    /** Asks the list to reveal the row with this identity (Show). */
    onreveal: (identity: string) => void
    /** Asks the list to conceal the row with this identity again (Hide). */
    onconceal: (identity: string) => void
  }

  let { row, revealed, onreveal, onconceal }: Props = $props()

  // RelativeDate's default options, so the text matches its other uses.
  const timeOptions: Intl.RelativeTimeFormatOptions = {
    numeric: 'always',
    style: 'narrow',
  }

  let date = $derived(usableDate(row.sortAt))
  let time = $derived(
    date ? formatRelativeDate(date, timeOptions, $locale) : '',
  )

  // A labelled or still-labelled subject is concealed under the blur setting
  // until the list reveals it; the banner stays once revealed.
  let blurred = $derived(isSensitiveRow(row) && settings.nsfwBlur)
  let concealed = $derived(blurred && !revealed)

  const bodyId = $props.id()

  // The helpers read the locale through `t.get`, so `$locale` is read here to
  // follow it live.
  let preview = $derived.by(() => {
    void $locale
    return subjectText(row.subject)
  })
  let linkName = $derived.by(() => {
    void $locale
    return notificationLinkName(row, { time, concealed })
  })

  let thumbnail = $derived.by(() => {
    const url = row.subject.thumbnail
    return url && isWebUrl(url) ? url : undefined
  })

  let showBody = $derived(!concealed && Boolean(preview || thumbnail))

  // A removed or deleted subject has nothing left to appeal.
  let canAppeal = $derived(
    row.reason === 'contentLabeled' && !row.subject.status,
  )
  let appealOpen = $state(false)
</script>

<div
  data-unread={row.isRead === false ? 'true' : undefined}
  class={[
    'rounded-xl border border-slate-200 dark:border-zinc-800 transition-colors',
    'hover:border-slate-300 dark:hover:border-zinc-700',
    row.isRead === false && 'bg-primary-900/5 dark:bg-primary-100/5',
  ]}
>
  <a
    href={notificationHref(row)}
    aria-label={linkName}
    class="flex flex-col gap-3 p-3 rounded-xl"
  >
    <div data-part="header" class="flex items-center gap-2.5 min-w-0">
      <span
        data-part="title"
        class="flex flex-1 min-w-0 items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-zinc-100"
      >
        <Icon src={Flag} size="14" class="shrink-0" />
        {$t(moderationOutcomeKey(row))}
      </span>
      {#if date}
        <time
          data-part="row-time"
          datetime={date.toISOString()}
          title={date.toLocaleString()}
          class="shrink-0 self-start text-xs text-slate-600 dark:text-zinc-400"
        >
          {time}
        </time>
      {/if}
    </div>
    <div id={bodyId} class={['flex items-start gap-3', !showBody && 'hidden']}>
      {#if !concealed}
        {#if preview}
          <div
            data-part="preview-quote"
            class="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/30 px-3 py-2.5"
          >
            <p
              data-part="preview"
              class="text-sm text-slate-600 dark:text-zinc-400 line-clamp-3 break-words"
            >
              {preview}
            </p>
          </div>
        {/if}
        {#if thumbnail}
          <img
            data-part="thumbnail"
            src={thumbnail}
            alt={row.subject.thumbnailAlt ?? ''}
            loading="lazy"
            class="ml-auto size-16 shrink-0 rounded-lg object-cover"
          />
        {/if}
      {/if}
    </div>
  </a>
  {#if canAppeal}
    <div class="px-3 pb-3">
      <Button size="sm" onclick={() => (appealOpen = true)}>
        {$t('routes.notifications.moderation.appeal')}
      </Button>
    </div>
  {/if}
  {#if blurred}
    <SensitiveRowBanner
      expanded={revealed}
      controls={bodyId}
      onshow={() => onreveal(notificationIdentity(row))}
      onhide={() => onconceal(notificationIdentity(row))}
      class="mx-3 mb-3"
    />
  {/if}
</div>

<!-- Mounted only while open: the list renders many rows. -->
{#if appealOpen}
  <AppealDialog
    bind:open={appealOpen}
    origin="instance"
    subject={{ uri: row.subject.uri, cid: row.subject.cid }}
    currentVersionHref={notificationHref(row)}
  />
{/if}
