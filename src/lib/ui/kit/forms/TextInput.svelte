<script module lang="ts">
  import { Label } from '$lib/ui/kit'
  import type { HTMLInputAttributes } from 'svelte/elements'
  import { generateID } from './helper'

  export type Size = keyof typeof sizeClass
  export type Shadow = keyof typeof shadowClass

  export const sizeClass = {
    sm: 'px-3 py-1',
    md: 'px-3.5 py-1.5',
    lg: 'px-5 py-3',
  }

  export const shadowClass = {
    sm: 'shadow-xs',
    none: 'shadow-none',
  }

  interface Props extends Omit<HTMLInputAttributes, 'size' | 'prefix'> {
    label?: string | undefined
    placeholder?: string
    disabled?: boolean
    required?: boolean
    size?: Size
    id?: string
    inlineAffixes?: boolean
    shadow?: Shadow
    element?: HTMLInputElement | undefined
    class?: string
    customLabel?: import('svelte').Snippet
    prefix?: import('svelte').Snippet
    suffix?: import('svelte').Snippet
    children?: import('svelte').Snippet
  }

  export type { Props as TextInputProps }
</script>

<script lang="ts">
  let {
    label = undefined,
    value = $bindable(),
    placeholder = '',
    disabled = false,
    required = false,
    size = 'md',
    id = generateID(),
    inlineAffixes = false,
    shadow = 'sm',
    element = $bindable(),
    class: clazz = '',
    customLabel: passedCustomLabel,
    prefix,
    suffix,
    children,
    ...rest
  }: Props = $props()
</script>

<div class="flex min-w-0 flex-col gap-1.5 {clazz}">
  {#if passedCustomLabel || label}
    <Label
      for={id}
      text={label}
      class={[
        'relative',
        required && "after:content-['*'] after:text-error after:ml-1",
      ]}
    >
      {@render passedCustomLabel?.()}
    </Label>
  {/if}
  <div
    class={[shadowClass[shadow], 'form-field flex items-center text-sm', clazz]}
  >
    {#if prefix}
      <div
        class={[
          'rounded-xl rounded-r-none text-muted',
          inlineAffixes && 'pr-0 w-8',
          sizeClass[size],
        ]}
      >
        {@render prefix?.()}
      </div>
    {/if}
    <input
      type="text"
      {id}
      {placeholder}
      {disabled}
      bind:value
      bind:this={element}
      {required}
      {...rest}
      class={[
        sizeClass[size],
        'rounded-xl z-10',
        prefix && 'rounded-l-none',
        prefix && inlineAffixes && 'border-l-0',
        suffix && 'rounded-r-none',
        suffix && inlineAffixes && 'border-r-0',
        clazz,
      ]}
    />
    {#if suffix}
      <div
        class={[
          'rounded-xl rounded-l-none text-muted h-full',
          inlineAffixes && 'pl-0',
        ]}
      >
        {@render suffix?.()}
      </div>
    {/if}
  </div>
  {@render children?.()}
</div>
