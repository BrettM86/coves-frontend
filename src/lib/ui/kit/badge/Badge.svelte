<script lang="ts">
  const badgeColor = {
    'red-subtle': 'bg-error/12 dark:bg-error/20 text-error',
    'green-subtle': 'bg-success/12 dark:bg-success/20 text-success',
    'yellow-subtle': 'bg-warning/15 dark:bg-warning/20 text-warning',
    'gray-subtle':
      'bg-slate-200/70 dark:bg-zinc-800/70 text-slate-700 dark:text-zinc-300',
    'blue-subtle': 'bg-link/12 dark:bg-link/20 text-link',
    custom: '',
  }

  const badgeRoundness = {
    full: 'rounded-full',
    md: 'rounded-md',
    custom: '',
  }

  type BadgeColor = keyof typeof badgeColor
  type BadgeRoundness = keyof typeof badgeRoundness

  interface Props {
    label?: string
    color?: BadgeColor
    rounding?: BadgeRoundness
    allowIconOnly?: boolean
    class?: string
    icon?: import('svelte').Snippet
    children?: import('svelte').Snippet
  }

  let {
    label = '',
    color = 'gray-subtle',
    rounding = 'full',
    allowIconOnly = false,
    class: clazz = '',
    icon,
    children,
    ...rest
  }: Props = $props()
</script>

<span
  {...rest}
  class={[
    allowIconOnly && 'max-md:px-1.5 max-md:py-1.5',
    'text-xs font-medium flex items-center gap-1 ring-1 ring-black/20 dark:ring-white/20 ring-inset px-2 py-1',
    badgeRoundness[rounding],
    badgeColor[color],
    clazz,
  ]}
  title={label}
>
  {@render icon?.()}
  <span class={allowIconOnly ? 'sr-only md:contents' : 'contents'}>
    {@render children?.()}
  </span>
</span>
