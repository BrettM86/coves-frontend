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
    'bg-error/8 text-slate-700 dark:bg-error/12 dark:text-zinc-300',
    'border border-error/25',
    clazz,
  ]}
  {style}
>
  <Icon src={Ban} size="18" class="mt-0.5 shrink-0 text-error" />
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
        class="mt-1 border-s-2 border-error/30 ps-3 whitespace-pre-line break-words"
      >
        {removal.reason}
      </p>
    {/if}
  </div>
</div>
