<script lang="ts">
  import { motionDuration } from '$lib/ui/kit/util/motion'
  import { Spinner } from '$lib/ui/kit'
  import type { Snippet } from 'svelte'
  import {
    Icon,
    Check,
    CircleAlert,
    CircleCheck,
    Info,
    TriangleAlert,
  } from '$lib/ui/kit/icon'
  import { expoOut } from 'svelte/easing'
  import { fly, scale } from 'svelte/transition'
  import { removeToast, type Toast, toastColors } from './toasts'

  interface Props {
    toast: Toast
    /** Renders `toast.content`; plain text when omitted. */
    content?: Snippet<[Toast]>
  }

  let { toast, content }: Props = $props()

  const icons = {
    info: Info,
    success: CircleCheck,
    warning: TriangleAlert,
    error: CircleAlert,
  }
</script>

<div
  class={[
    toastColors[toast.type],
    'flex flex-row items-start gap-2 rounded-xl border px-4 py-3.5 shadow-md',
    'w-[356px] max-w-[calc(100vw-2.5rem)]',
    toast.long && 'sm:w-full sm:max-w-lg',
  ]}
  in:fly={{
    y: 8,
    duration: motionDuration(180),
    easing: expoOut,
  }}
  out:scale={{
    start: 0.97,
    duration: motionDuration(150),
    easing: expoOut,
  }}
>
  {#if toast.loading}
    <div class="shrink-0 mt-px" aria-hidden="true"><Spinner width={20} /></div>
  {:else}
    <Icon size="20" class="shrink-0 mt-px" src={icons[toast.type]} />
  {/if}
  <div
    class="flex flex-col min-w-0 flex-1 break-words text-reading font-medium leading-snug"
  >
    {#if toast.title}
      <p class="font-semibold">{toast.title}</p>
    {/if}
    {#if content}
      {@render content(toast)}
    {:else}
      <p>{toast.content}</p>
    {/if}
  </div>
  {#if toast.action}
    <button
      onclick={() => {
        toast.action?.()
        removeToast(toast.id)
      }}
      class="shrink-0 -my-1 -mr-1 rounded-md p-1 text-inherit hover:ring-1"
    >
      <Icon src={Check} size="18" />
    </button>
  {/if}
</div>
