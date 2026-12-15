<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    children: Snippet
  }

  let { children }: Props = $props()
</script>

<div
  class="text-muted font-medium text-sm motion-safe:animate-pulse"
  aria-busy="true"
  aria-live="polite"
>
  {@render children?.()}
</div>
