<script lang="ts">
  import type { Snippet } from 'svelte'
  import Avatar from '../generic/Avatar.svelte'

  interface Props {
    href?: string
    icon?: string
    title: string
    detail?: string
    orientation?: 'vertical' | 'horizontal'
    children?: Snippet
  }

  let {
    href,
    icon,
    title,
    detail,
    children,
    orientation = 'horizontal',
  }: Props = $props()
</script>

<div
  class={[
    'flex gap-2 p-5',
    orientation == 'horizontal'
      ? 'flex-row items-center'
      : 'flex-col items-start',
  ]}
>
  <Avatar url={icon} alt={title} width={detail ? 32 : 24} circle={false} />
  <a class="min-w-0 flex-1 flex flex-col group" {href}>
    <h3 class="font-semibold text-base wrap-anywhere leading-5">
      {title}
    </h3>
    <p class="content-metadata text-muted wrap-anywhere">
      {detail}
    </p>
  </a>
  <div class="flex shrink-0 flex-row gap-2 items-center">
    {@render children?.()}
  </div>
</div>
