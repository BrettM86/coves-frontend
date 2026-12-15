<script lang="ts">
  import { page } from '$app/state'
  import { Button } from '$lib/ui/kit'
  import type { ButtonProps } from '$lib/ui/kit/button/Button.svelte'
  import { Icon, type IconSource } from '$lib/ui/kit/icon'
  interface Props extends ButtonProps {
    href?: string | undefined
    icon?: IconSource | undefined
    class?: string
    label?: string
    exact?: boolean
    /** Disable for duplicate links when another item marks the current page. */
    trackCurrent?: boolean
    customIcon?: import('svelte').Snippet<[{ selected: boolean }]>
    children?: import('svelte').Snippet
  }

  let {
    href,
    icon,
    class: clazz = '',
    customIcon,
    children,
    label,
    exact = false,
    trackCurrent = true,
    ...rest
  }: Props = $props()

  const selected = $derived.by(() => {
    if (!trackCurrent || !href) return false
    const target = new URL(href, page.url)
    return (
      target.origin === page.url.origin &&
      (page.url.pathname === target.pathname ||
        (!exact && page.url.pathname.startsWith(target.pathname + '/')))
    )
  })
</script>

<Button
  color="none"
  alignment="left"
  rounding="none"
  {...rest}
  {href}
  weight="none"
  aria-current={selected ? 'page' : undefined}
  class={['navigation-item navigation-link min-h-9', clazz]}
  shadow="none"
>
  {#snippet prefix()}
    {#if customIcon}
      {@render customIcon({ selected })}
    {:else if icon}
      <Icon src={icon} size="18" />
    {/if}
  {/snippet}
  {label}
  {@render children?.()}
</Button>
