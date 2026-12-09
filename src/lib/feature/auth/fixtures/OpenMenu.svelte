<!--
  A stand-in for the kit Menu that renders its trigger and its items open,
  without floating-ui positioning, which jsdom cannot run quickly.
-->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Attachment } from 'svelte/attachments'

  let {
    target,
    children,
  }: {
    target?: Snippet<[Attachment]>
    children?: Snippet<[boolean]>
  } = $props()

  const noAttachment: Attachment = () => {}
</script>

{@render target?.(noAttachment)}
<div role="menu">
  {@render children?.(true)}
</div>
