<script lang="ts">
  import { locale } from '$lib/app/state/i18n'
  import Avatar from '$lib/ui/generic/Avatar.svelte'
  import { formatRelativeDate } from '$lib/ui/util/RelativeDate.svelte'
  import {
    type CommunityInvitationNotificationRow,
    invitationSentence,
    notificationHref,
    notificationLinkName,
  } from './rows'
  import { usableDate } from './timestamp'

  interface Props {
    row: CommunityInvitationNotificationRow
  }

  let { row }: Props = $props()

  // RelativeDate's default options, so the text matches its other uses.
  const timeOptions: Intl.RelativeTimeFormatOptions = {
    numeric: 'always',
    style: 'narrow',
  }

  // Undefined when sortAt is not a usable date, which drops the time.
  let date = $derived(usableDate(row.sortAt))
  let time = $derived(
    date ? formatRelativeDate(date, timeOptions, $locale) : '',
  )

  // Both helpers read the locale through `t.get`, so `$locale` is read here to
  // follow it live.
  let sentence = $derived.by(() => {
    void $locale
    return invitationSentence(row)
  })
  let linkName = $derived.by(() => {
    void $locale
    return notificationLinkName(row, { time, concealed: false })
  })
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
    class="flex items-center gap-2.5 p-3 rounded-xl min-w-0"
  >
    <Avatar
      url={row.author.avatar}
      did={row.author.did}
      alt={row.author.did}
      width={32}
      class="shrink-0"
    />
    <span
      data-part="sentence"
      class="flex-1 min-w-0 text-sm text-slate-900 dark:text-zinc-100 break-words"
    >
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
  </a>
</div>
