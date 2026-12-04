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
    /** Grey text that follows the typed value, such as a handle's domain. */
    suffix?: string
    /** Shown at the end of the line, such as a status icon. */
    end?: Snippet
    value?: string
    children?: Snippet
  }

  let {
    label,
    name,
    icon,
    suffix,
    end,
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
    {#if suffix}
      <!-- The hidden mirror sizes the input to its text, so the suffix sits
           right after what was typed. -->
      <span class="flex min-w-0 flex-1 items-center overflow-hidden">
        <span class="inline-grid min-w-0">
          <span
            aria-hidden="true"
            class="invisible col-start-1 row-start-1 min-w-[2px] whitespace-pre py-2 text-base"
          >
            {value || rest.placeholder || ''}
          </span>
          <input
            id={name}
            {name}
            bind:value
            size={1}
            class="{inputClass} col-start-1 row-start-1 w-0 min-w-full flex-none"
            {...rest}
          />
        </span>
        <label
          for={name}
          data-suffix
          class="flex-1 cursor-text whitespace-nowrap py-2 text-base text-slate-500 dark:text-zinc-500"
        >
          {suffix}
        </label>
      </span>
    {:else}
      <input id={name} {name} bind:value class={inputClass} {...rest} />
    {/if}
    {@render end?.()}
  </div>
  {@render children?.()}
</div>
