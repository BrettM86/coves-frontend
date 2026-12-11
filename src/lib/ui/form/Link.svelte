<script lang="ts">
  import type { HTMLAnchorAttributes } from 'svelte/elements'

  interface Props extends HTMLAnchorAttributes {
    href: string
    highlight?: boolean
    children?: import('svelte').Snippet
    class?: string
    icon?: import('svelte').Snippet
  }

  let {
    href,
    highlight = false,
    children,
    class: clazz = '',
    icon,
    ...rest
  }: Props = $props()
</script>

<a
  {...rest}
  {href}
  class={[
    'hover:underline max-w-full inline-flex items-center gap-1',
    highlight && 'text-link',
    clazz,
  ]}
>
  {@render icon?.()}
  {@render children?.()}
</a>
