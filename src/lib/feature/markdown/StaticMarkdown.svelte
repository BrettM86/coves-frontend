<script lang="ts" module>
  import guidelines from '$lib/assets/community-guidelines.md?raw'
  import legal from '$lib/assets/legal.md?raw'

  const sources = { guidelines, legal }
</script>

<script lang="ts">
  import MarkdownView from './MarkdownView.svelte'
  import { tokenize } from './pipeline'

  interface Props {
    document: keyof typeof sources
  }

  let { document }: Props = $props()

  let tokens = $derived(tokenize(sources[document]))
</script>

<!--
  @component
  One of the documents that ship with the app, which may be longer than user
  text. It takes a name, not a source, so user text cannot skip the size
  limit. Import it only from the static pages: it carries the documents.
-->
<MarkdownView parsed={{ kind: 'tokens', tokens }} />
