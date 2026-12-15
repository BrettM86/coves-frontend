<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    depth?: number
    raw?: string | undefined
    children?: Snippet
  }

  let { depth = 0, raw = undefined, children }: Props = $props()
</script>

{#if depth >= 1 && depth <= 6 && Number.isInteger(depth)}
  <svelte:element this={`h${depth}`}>{@render children?.()}</svelte:element>
{:else}
  {raw}
{/if}
