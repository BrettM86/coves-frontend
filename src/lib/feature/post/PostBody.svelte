<script lang="ts">
  import type { PostEmbed } from '$lib/api/coves/types'
  import Markdown from '$lib/feature/markdown/Markdown.svelte'
  import RichText from '$lib/feature/richtext/RichText.svelte'
  import { hasFacets } from '$lib/feature/richtext/facets'
  import { Button } from '$lib/ui/kit'
  import { Icon, ChevronsDown } from '$lib/ui/kit/icon'
  import type { ClassValue } from 'svelte/elements'

  const MAX_HEIGHT = 192
  /** UTF-16 units of the body shown while collapsed, or in a `preview`. */
  const PREVIEW_LENGTH = 1000

  let element = $state<Element>()

  function isOverflown(element: Element) {
    if (!element) return false

    return element.scrollHeight > MAX_HEIGHT
  }

  interface Props {
    collapsible?: boolean
    /** Render only the start of a faceted body, with no expand control (feed
     * cards). An unfaceted body is not shortened by this. */
    preview?: boolean
    body: string
    /** Rich text facets from the record; when present the body is rendered
     * as canonical plaintext with facet annotations instead of markdown. */
    facets?: unknown[]
    /** The post's embed; its images back `#image` placements in the body. */
    embed?: PostEmbed
    /** False leaves placed images out of the body (feed cards). */
    inlineImages?: boolean
    clickThrough?: boolean
    element?: string
    style?: string
    class?: ClassValue
  }

  let {
    body,
    collapsible = true,
    preview = false,
    facets = undefined,
    embed = undefined,
    inlineImages = true,
    clickThrough = false,
    element: htmlElement = 'div',
    style = '',
    class: clazz = '',
  }: Props = $props()

  /** Bumped when a placed image loads: the body grew, so measure again. */
  let imageLoads = $state(0)
  /** The collapsed body leaves text out, however short it measures. */
  let cut = $derived(body.length > PREVIEW_LENGTH)
  let overflows = $derived.by(() => {
    void imageLoads
    return cut || (element ? isOverflown(element) : false)
  })

  let expanded = $state(false)
  let fullyExpanded = $derived(!collapsible || expanded)
  $effect(() => {
    expanded = !overflows
  })
</script>

<svelte:element
  this={htmlElement}
  {style}
  class={[
    collapsible && fullyExpanded && 'text-muted',
    !fullyExpanded && [
      'overflow-hidden bg-linear-to-b text-transparent from-slate-600 via-slate-600',
      'dark:from-zinc-400 dark:via-zinc-400 bg-clip-text z-0 max-h-36',
      // Room for the expand button below a short preview.
      cut && 'min-h-24',
    ],
    clickThrough && 'pointer-events-none',
    clazz,
  ]}
  bind:this={element}
>
  {#if hasFacets(facets)}
    <!-- Facets are byte offsets into the exact content, so RichText gets the
         whole body and makes the cut itself. -->
    <RichText
      content={body}
      {facets}
      {embed}
      {inlineImages}
      previewLength={preview || !fullyExpanded ? PREVIEW_LENGTH : undefined}
      onimageload={() => imageLoads++}
    />
  {:else}
    <Markdown
      source={body}
      previewLength={fullyExpanded ? undefined : PREVIEW_LENGTH}
    />
  {/if}
  {#if collapsible && overflows}
    <Button
      onclick={() => (expanded = !expanded)}
      size="square-md"
      color="ghost"
      class={[
        'text-black dark:text-white absolute z-10 isolate pointer-events-auto left-0 bottom-0 transition-colors',
        'left-1/2 -translate-x-1/2 mb-4 hover:backdrop-blur-lg bg-slate-100 dark:bg-zinc-900/70',
        expanded && 'shadow-md rotate-180 sticky bottom-16',
      ]}
      title="Expand"
    >
      <Icon src={ChevronsDown} size="20" />
    </Button>
  {/if}
</svelte:element>
