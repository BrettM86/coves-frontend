<script lang="ts">
  import type { Snippet } from 'svelte'
  import { getMarkdownContext } from '../Markdown.svelte'

  interface Props {
    children?: Snippet
  }

  let { children }: Props = $props()

  const options = getMarkdownContext()
</script>

{#if options.inline}
  {@render children?.()}
{:else}
  <p>{@render children?.()}</p>
{/if}
