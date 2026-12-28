<script lang="ts">
  import {
    type Middleware,
    type Placement,
    type Strategy,
    flip,
    offset,
    shift,
  } from '@floating-ui/dom'
  import { Popover } from '$lib/ui/kit'
  import { autoHideScrollbar } from '$lib/ui/kit/util/auto-hide-scrollbar'
  import type { Snippet } from 'svelte'
  import type { Attachment } from 'svelte/attachments'

  interface Props {
    openOnHover?: boolean
    open?: boolean
    placement?: Placement
    middleware?: Middleware[]
    strategy?: Strategy
    class?: string
    target?: Snippet<[Attachment]>
    children?: import('svelte').Snippet<[boolean]>
  }

  let {
    openOnHover = false,
    open = $bindable(false),
    placement = 'bottom-start',
    middleware = [offset(6), shift({ padding: 6 }), flip()],
    strategy = 'absolute',
    target,
    children,
    ...rest
  }: Props = $props()
</script>

<Popover
  {openOnHover}
  {placement}
  {middleware}
  {strategy}
  {target}
  {...rest}
  bind:open
  popoverClass="rounded-xl w-full max-w-72"
>
  {#snippet popover()}
    <div
      {@attach autoHideScrollbar}
      class="w-full max-w-sm max-h-[min(32rem,80dvh)] overflow-auto list-none shadow-lg rounded-xl"
    >
      <div
        class="flex flex-col p-1 list-none raised-surface rounded-xl gap-px"
        role="menu"
      >
        {@render children?.(open)}
      </div>
    </div>
  {/snippet}
</Popover>
