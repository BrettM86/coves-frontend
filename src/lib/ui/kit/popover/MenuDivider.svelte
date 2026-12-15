<script lang="ts">
  import type { Snippet } from 'svelte'

  let {
    showLabel = false,
    hidden = false,
    children,
  }: { showLabel?: boolean; hidden?: boolean; children: Snippet } = $props()
</script>

<div
  class={[
    'text-muted secondary-label font-semibold mx-3 my-1.5 flex items-center gap-1',
    hidden && 'sr-only',
  ]}
>
  <div class={[!showLabel && 'sr-only']}>{@render children?.()}</div>
  <hr class={['shrink flex-1 border-card-border', !showLabel && '-mx-4']} />
</div>
