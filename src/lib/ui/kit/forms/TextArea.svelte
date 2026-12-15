<script module lang="ts">
  import { Label } from '$lib/ui/kit'
  import type { ClassValue, HTMLTextareaAttributes } from 'svelte/elements'
  import { generateID } from './helper'

  export type Size = keyof typeof sizeClass

  export const sizeClass = {
    sm: 'p-3',
    md: 'p-4',
    lg: 'p-5',
  }

  interface Props extends HTMLTextareaAttributes {
    label?: string | undefined
    value?: string
    placeholder?: string
    disabled?: boolean
    required?: boolean
    size?: Size
    id?: string
    rows?: number
    element?: HTMLTextAreaElement | undefined
    class?: ClassValue
    customLabel?: import('svelte').Snippet
    suffix?: import('svelte').Snippet
    children?: import('svelte').Snippet
  }

  export type { Props as TextAreaProps }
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
    rows = 4,
    element = $bindable(),
    class: clazz = '',
    customLabel,
    suffix,
    children,
    ...rest
  }: Props = $props()
</script>

<div class="flex min-w-0 flex-col gap-1.5 {clazz}">
  {#if customLabel || label}
    <Label
      for={id}
      text={label}
      class={required ? "after:content-['*'] after:text-error after:ml-1" : ''}
    >
      {@render customLabel?.()}
    </Label>
  {/if}
  <div class="form-field flex flex-col items-center text-sm {clazz}">
    <textarea
      {id}
      {placeholder}
      {disabled}
      {required}
      {rows}
      bind:value
      bind:this={element}
      {...rest}
      class={[
        sizeClass[size],
        'rounded-xl z-10',
        suffix && 'rounded-b-none',
        clazz,
      ]}
    ></textarea>
    {#if suffix}
      <div
        class="{sizeClass[size]} w-full text-muted
      flex items-center"
      >
        {@render suffix?.()}
      </div>
    {/if}
  </div>
  {@render children?.()}
</div>
