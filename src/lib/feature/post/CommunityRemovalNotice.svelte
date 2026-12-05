<script lang="ts">
  import type { CommunityRemoval } from '$lib/api/coves/types'
  import { t } from '$lib/app/state/i18n'
  import { communityRemovalCodeLabel } from '$lib/feature/moderation/community-removal-code'
  import { Icon, Ban } from '$lib/ui/kit/icon'
  import type { ClassValue } from 'svelte/elements'

  interface Props {
    removal: CommunityRemoval
    class?: ClassValue
    style?: string
  }

  let { removal, class: clazz = '', style = '' }: Props = $props()
</script>

<!-- Shown to the author: the post stays visible to them, removed for everyone else. -->
<div
  data-testid="community-removal-notice"
  class={[
    'flex gap-3 rounded-xl px-4 py-3 text-sm',
    'bg-red-50 text-slate-700 dark:bg-red-950/30 dark:text-zinc-300',
    'border border-red-200 dark:border-red-900/50',
    clazz,
  ]}
  {style}
>
  <Icon
    src={Ban}
    size="18"
    class="mt-0.5 shrink-0 text-red-600 dark:text-red-400"
  />
  <div class="flex min-w-0 flex-col gap-1">
    <p class="font-medium text-slate-900 dark:text-zinc-100">
      {$t('post.communityRemoval.title')}
    </p>
    <p class="text-slate-600 dark:text-zinc-400">
      {$t(communityRemovalCodeLabel(removal.code))}
    </p>
    {#if removal.reason}
      <p
        data-testid="community-removal-message"
        class="mt-1 border-s-2 border-red-200 ps-3 whitespace-pre-line break-words dark:border-red-900/50"
      >
        {removal.reason}
      </p>
    {/if}
  </div>
</div>
