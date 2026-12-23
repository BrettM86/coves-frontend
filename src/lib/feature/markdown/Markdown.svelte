<script lang="ts">
  import type { ClassValue } from 'svelte/elements'
  import MarkdownView from './MarkdownView.svelte'
  import { parseMarkdown, parseMarkdownPreview } from './parse'

  interface Props {
    source?: string
    /** Shows at most this many UTF-16 units of `source`. */
    previewLength?: number
    inline?: boolean
    noLinks?: boolean
    noStyle?: boolean
    style?: string
    class?: ClassValue
  }

  let { source = '', previewLength, ...rest }: Props = $props()

  let parsed = $derived(
    previewLength === undefined
      ? parseMarkdown(source)
      : parseMarkdownPreview(source, previewLength),
  )
</script>

<MarkdownView {parsed} {...rest} />
