<script lang="ts">
  interface Props {
    ordered: boolean
    start: number
    children?: import('svelte').Snippet
  }

  let { ordered, start, children }: Props = $props()
</script>

{#if ordered}
  <ol {start}>
    {@render children?.()}
  </ol>
{:else}
  <ul>
    {@render children?.()}
  </ul>
{/if}
