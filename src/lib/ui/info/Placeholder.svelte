<script lang="ts">
  import { Icon, type IconSource } from '$lib/ui/kit/icon'
  import type { ClassValue } from 'svelte/elements'

  interface Props {
    icon?: IconSource | undefined
    title: string
    description?: string | undefined
    class?: ClassValue
    children?: import('svelte').Snippet
    iconClass?: ClassValue
  }

  let {
    icon = undefined,
    title,
    description = undefined,
    class: clazz = '',
    children,
    iconClass,
  }: Props = $props()
</script>

<div
  class="text-muted flex flex-col w-full max-w-sm mx-auto items-center gap-4 {clazz}"
>
  <div class="flex flex-col gap-2 items-center max-w-sm">
    {#if icon}
      <div
        class={[
          iconClass ? iconClass : 'bg-recessed p-3 rounded-full text-community',
        ]}
      >
        <Icon src={icon} size="28" />
      </div>
    {/if}
    <div class="space-y-1.5 wrap-anywhere">
      <h1 class="surface-title text-slate-900 dark:text-zinc-100 text-center">
        {title}
      </h1>
      {#if description}
        <p
          class="text-center text-sm leading-reading max-w-80 mx-auto text-balance"
        >
          {description}
        </p>
      {/if}
    </div>
  </div>
  {@render children?.()}
</div>
