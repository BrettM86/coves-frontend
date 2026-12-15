<script lang="ts">
  import { Icon, type IconSource } from '$lib/ui/kit/icon'
  import type { ClassValue, HTMLAttributes } from 'svelte/elements'

  type Elevation = keyof typeof elevationClass
  type Padding = keyof typeof paddingClass
  type Rounding = keyof typeof roundedClass
  type Color = keyof typeof colorClass

  const elevationClass = {
    flat: '',
    low: 'shadow-2xs',
    medium: 'shadow-xs',
    high: 'shadow-md',
    xhigh: 'shadow-lg',
    max: 'shadow-xl',
  }

  const paddingClass = {
    none: '',
    xs: 'p-1.5',
    sm: 'p-2',
    md: 'p-4',
    lg: 'p-5',
    xl: 'p-6',
  }

  const roundedClass = {
    none: '',
    sm: 'rounded-xs',
    md: 'rounded-md',
    lg: 'rounded-lg',
    xl: 'rounded-xl',
    '2xl': 'rounded-2xl',
    '3xl': 'rounded-3xl',
    full: 'rounded-full',
  }

  const colorClass = {
    default: 'raised-surface hover:bg-inset-hover',
    distinct: 'raised-surface',
    transparent: 'border border-inset-border',
    uniform: 'raised-surface',
    info: 'material-info',
    warning: 'material-warning',
    success: 'material-success',
    error: 'material-error',
    none: '',
  }

  interface Props extends HTMLAttributes<HTMLElement> {
    elevation?: Elevation
    padding?: Padding
    rounding?: Rounding
    color?: Color
    element?: string
    icon?: IconSource
    class?: ClassValue
    children?: import('svelte').Snippet
    [key: string]: any
  }

  let {
    elevation = 'low',
    padding = 'md',
    rounding = 'xl',
    color = 'uniform',
    element = 'div',
    icon,
    class: clazz = '',
    children,
    ...rest
  }: Props = $props()
</script>

<svelte:element
  this={element}
  {...rest}
  class={[
    elevationClass[elevation],
    paddingClass[padding],
    roundedClass[rounding],
    colorClass[color],
    'text-sm',
    clazz,
  ]}
>
  {#if icon}
    <Icon
      src={icon}
      size="20"
      class="inline-block rounded-lg clear-both float-left mr-2"
    />
  {/if}
  {@render children?.()}
</svelte:element>
