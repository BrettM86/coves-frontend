<script lang="ts">
  import { locale, t } from '$lib/app/state/i18n'
  import { LOCAL_INSTANCE_DOMAIN } from '$lib/app/state/instance/domain'
  import { settings } from '$lib/app/state/settings.svelte'
  import { isWebUrl } from '$lib/app/util/url'
  import { communityDisplayName } from '$lib/feature/community/helpers'
  import AppealDialog from '$lib/feature/moderation/AppealDialog.svelte'
  import { communityHosting } from '$lib/feature/moderation/community-label-source'
  import { Button } from '$lib/ui/kit'
  import { Flag, Icon, MessageSquare } from '$lib/ui/kit/icon'
  import { formatRelativeDate } from '$lib/ui/util/RelativeDate.svelte'
  import {
    isBanRow,
    isRemovalRow,
    isSensitiveRow,
    moderationOutcomeSentence,
    notificationHref,
    notificationIdentity,
    notificationLinkName,
    placeholderCopyKey,
    removalCodeLabel,
    removalCommentPreview,
    subjectText,
    type ModerationNotificationRow,
  } from './rows'
  import SensitiveRowBanner from './SensitiveRowBanner.svelte'
  import { usableDate } from './timestamp'

  interface Props {
    row: ModerationNotificationRow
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
  let sentence = $derived.by(() => {
    void $locale
    return moderationOutcomeSentence(row, { concealed })
  })
  // The author's own comment preview on a removal or restore (shown even
  // while the comment is removed), or a label row's subject.
  let preview = $derived.by(() => {
    void $locale
    if (isBanRow(row)) return undefined
    if (isRemovalRow(row)) return removalCommentPreview(row)
    return subjectText(row.subject)
  })
  // A removal's code label; an instance row's reason is a token, shown only
  // as this label. A restore shows no code or reason.
  let reasonLabel = $derived.by(() => {
    void $locale
    return row.reason === 'contentRemoved' ? removalCodeLabel(row) : undefined
  })
  // A ban's reason, or a community's message with its removal; free text the
  // row never shows while concealed.
  let reasonQuote = $derived.by(() => {
    if (concealed) return undefined
    if (isBanRow(row)) return row.banReason?.trim() || undefined
    if (row.reason === 'contentRemoved' && row.removalScope === 'community') {
      return row.removalReason?.trim() || undefined
    }
    return undefined
  })
  // A lifted removal whose subject is still unavailable (another removal, or
  // a delete) says so.
  let statusNote = $derived.by(() => {
    void $locale
    if (row.reason !== 'contentRestored' || !row.subject.status)
      return undefined
    return t.get(placeholderCopyKey(row.subject.status))
  })
  let linkName = $derived.by(() => {
    void $locale
    return notificationLinkName(row, { time, concealed })
  })

  let thumbnail = $derived.by(() => {
    if (isBanRow(row)) return undefined
    const { thumbnail: url, thumbnailAlt } = row.subject
    return url && isWebUrl(url) ? { url, alt: thumbnailAlt ?? '' } : undefined
  })

  let showBody = $derived(!concealed && Boolean(preview || thumbnail))

  // The community behind a community mark; undefined on a Coves moderation
  // label.
  let markCommunity = $derived(
    row.reason === 'contentLabeled' && row.labelScope === 'community'
      ? row.community
      : undefined,
  )
  // A removed or deleted subject has nothing left to appeal, and a mark by a
  // community hosted elsewhere is not appealed here.
  let appealSubject = $derived(
    row.reason === 'contentLabeled' &&
      !row.subject.status &&
      communityHosting(markCommunity?.origin, LOCAL_INSTANCE_DOMAIN) !==
        'remote'
      ? { uri: row.subject.uri, cid: row.subject.cid }
      : undefined,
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
        {sentence}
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
    {#if reasonLabel || reasonQuote}
      <p
        data-part="reason"
        class="text-sm text-slate-600 dark:text-zinc-400 line-clamp-3 break-words"
      >
        <Icon
          src={MessageSquare}
          size="14"
          class="inline-block align-[-2px] mr-1.5"
        />
        {#if reasonLabel}
          {$t('routes.notifications.moderation.reasonLine', {
            label: reasonLabel,
          })}
        {/if}
        {#if reasonQuote}
          {$t('routes.notifications.moderation.reasonQuote', {
            text: reasonQuote,
          })}
        {/if}
      </p>
    {/if}
    {#if statusNote}
      <p
        data-part="status-note"
        class="text-sm text-slate-600 dark:text-zinc-400"
      >
        {statusNote}
      </p>
    {/if}
    <div id={bodyId} class={['flex flex-col gap-3', !showBody && 'hidden']}>
      {#if !concealed}
        {#if preview || thumbnail}
          <div class="flex items-start gap-3">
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
                src={thumbnail.url}
                alt={thumbnail.alt}
                loading="lazy"
                class="ml-auto size-16 shrink-0 rounded-lg object-cover"
              />
            {/if}
          </div>
        {/if}
      {/if}
    </div>
  </a>
  {#if appealSubject}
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
{#if appealOpen && appealSubject}
  <AppealDialog
    bind:open={appealOpen}
    origin={markCommunity ? 'community' : 'instance'}
    subject={appealSubject}
    communityName={markCommunity && communityDisplayName(markCommunity)}
    currentVersionHref={notificationHref(row)}
  />
{/if}
