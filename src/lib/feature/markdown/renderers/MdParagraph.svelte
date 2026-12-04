<script lang="ts">
  import type { Snippet } from 'svelte'
  import { getMarkdownContext } from '../Markdown.svelte'

  interface Props {
    children?: Snippet
  }

  let { children }: Props = $props()

  const options = getMarkdownContext()
</script>

<p class={[!options.noStyle && 'leading-[1.7] break-words max-w']}>
  {@render children?.()}
</p>

<style>
  .max-w {
    max-width: 70ch;
  }
</style>
