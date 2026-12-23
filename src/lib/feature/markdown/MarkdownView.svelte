<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { Expandable } from '$lib/ui/kit'
  import type { ClassValue } from 'svelte/elements'
  import { setMarkdownContext } from './context'
  import MdTree from './MdTree.svelte'
  import type { ParsedMarkdown } from './parse'
  import {
    inlineRenderers,
    linklessInlineRenderers,
    renderers,
  } from './renderers/maps'

  interface Props {
    parsed: ParsedMarkdown
    inline?: boolean
    noLinks?: boolean
    noStyle?: boolean
    style?: string
    class?: ClassValue
  }

  let {
    parsed,
    inline = false,
    noLinks = false,
    noStyle = false,
    style = '',
    class: clazz = '',
  }: Props = $props()

  // A mounted renderer can switch between inline and block content.
  setMarkdownContext({
    get inline() {
      return inline
    },
  })

  const plainClass = 'whitespace-pre-wrap wrap-anywhere'
</script>

<!--
  @component
  Presents parsed Markdown. User text goes through Markdown.svelte, which
  parses it within the size limit.
-->
<svelte:element
  this={inline ? 'span' : 'article'}
  dir="auto"
  class={[!noStyle && (inline ? 'content-inline' : 'content-prose'), clazz]}
  {style}
>
  {#if parsed.kind === 'tokens'}
    <MdTree
      tokens={parsed.tokens}
      renderers={inline
        ? noLinks
          ? linklessInlineRenderers
          : inlineRenderers
        : renderers}
    />
  {:else if inline}
    <!-- Inline text can sit inside a link, where a disclosure is invalid. -->
    <span class={plainClass}>{parsed.text}</span>
  {:else if parsed.mayHaveSpoiler}
    <!-- Another source starts closed; more of the same one stays open. -->
    {#key parsed.source}
      <Expandable class="border-y border-slate-200 dark:border-zinc-800 py-2">
        {#snippet title()}
          <div class="text-left">{$t('content.spoiler.show')}</div>
        {/snippet}
        <p class={plainClass}>{parsed.text}</p>
      </Expandable>
    {/key}
  {:else}
    <p class={plainClass}>{parsed.text}</p>
  {/if}
</svelte:element>
