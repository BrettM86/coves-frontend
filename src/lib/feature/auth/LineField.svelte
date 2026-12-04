<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { LucideIcon } from '@lucide/svelte'
  import type { HTMLInputAttributes } from 'svelte/elements'
  import { Icon } from '$lib/ui/kit/icon'
  import { iconClass, inputClass, labelClass, lineClass } from './line-field'

  interface Props extends Omit<HTMLInputAttributes, 'class' | 'value'> {
    label: string
    name: string
    icon: LucideIcon
    value?: string
    children?: Snippet
  }

  let {
    label,
    name,
    icon,
    value = $bindable(''),
    children,
    ...rest
  }: Props = $props()
</script>

<div class="flex flex-col gap-1">
  <label for={name} class={labelClass}>
    {label}
    {#if rest.required}<span class="text-red-600 dark:text-red-400">
        *
      </span>{/if}
  </label>
  <div class={lineClass}>
    <Icon src={icon} size="20" class={iconClass} />
    <input id={name} {name} bind:value class={inputClass} {...rest} />
  </div>
  {@render children?.()}
</div>
