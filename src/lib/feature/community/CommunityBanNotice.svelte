<script lang="ts">
  import type { CommunityViewerState } from '$lib/api/coves/types'
  import { locale, t } from '$lib/app/state/i18n'
  import { Icon, Ban } from '$lib/ui/kit/icon'
  import { onMount } from 'svelte'
  import type { ClassValue } from 'svelte/elements'

  interface Props {
    viewer?: CommunityViewerState
    class?: ClassValue
  }

  let { viewer, class: clazz = '' }: Props = $props()

  // UTC for SSR and hydration so both render the same text; local after mount.
  let mounted = $state(false)
  onMount(() => {
    mounted = true
  })

  const endDate = $derived.by(() => {
    if (!viewer?.banExpiresAt) return undefined
    const date = new Date(viewer.banExpiresAt)
    if (Number.isNaN(date.getTime())) return undefined
    return new Intl.DateTimeFormat($locale, {
      dateStyle: 'long',
      timeZone: mounted ? undefined : 'UTC',
    }).format(date)
  })
</script>

<!-- Shown to a banned viewer on the community page. -->
{#if viewer?.banned}
  <div
    data-testid="community-ban-notice"
    role="status"
    class={[
      'flex gap-3 rounded-xl px-4 py-3 text-sm',
      'bg-red-50 text-slate-700 dark:bg-red-950/30 dark:text-zinc-300',
      'border border-red-200 dark:border-red-900/50',
      clazz,
    ]}
  >
    <Icon
      src={Ban}
      size="18"
      class="mt-0.5 shrink-0 text-red-600 dark:text-red-400"
    />
    <div class="flex min-w-0 flex-col gap-1">
      <p class="font-medium text-slate-900 dark:text-zinc-100">
        {$t('community.banNotice.title')}
      </p>
      {#if viewer.banReason}
        <p class="whitespace-pre-line break-words">
          {$t('community.banNotice.reason', { reason: viewer.banReason })}
        </p>
      {/if}
      {#if endDate}
        <p class="text-slate-600 dark:text-zinc-400">
          {$t('community.banNotice.expires', { date: endDate })}
        </p>
      {:else if !viewer.banExpiresAt}
        <p class="text-slate-600 dark:text-zinc-400">
          {$t('community.banNotice.permanent')}
        </p>
      {/if}
    </div>
  </div>
{/if}
