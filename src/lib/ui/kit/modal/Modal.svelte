<script lang="ts">
  import { autoHideScrollbar } from '$lib/ui/kit/util/auto-hide-scrollbar'
  import { motionDuration } from '$lib/ui/kit/util/motion'
  import { pushState, replaceState } from '$app/navigation'
  import { page } from '$app/state'
  import { Button } from '$lib/ui/kit'
  import Portal from '$lib/ui/kit/popover/Portal.svelte'
  import { onDestroy, type Snippet } from 'svelte'
  import { X } from '$lib/ui/kit/icon'
  import { expoOut } from 'svelte/easing'
  import type { ClassValue } from 'svelte/elements'
  import { fade, scale } from 'svelte/transition'
  import { trapFocus } from 'trap-focus-svelte'

  interface Props {
    action?: string | undefined
    open?: boolean
    title?: string | undefined | null
    label?: string
    closeLabel?: string
    dismissable?: boolean
    class?: ClassValue
    customTitle?: Snippet
    children?: Snippet
    actions?: Snippet<[{ action: string }]>
    ondismissed?: () => void
    onaction?: () => void
  }

  let {
    action = undefined,
    open = $bindable(false),
    title = undefined,
    label = undefined,
    closeLabel = 'Close',
    dismissable = true,
    customTitle,
    children,
    actions,
    ondismissed,
    onaction,
    class: clazz = '',
  }: Props = $props()

  const modalId = Math.random().toString()

  let el = $state<HTMLElement>()
  let hasHistoryEntry = false

  $effect(() => {
    if (open && modalId && !hasHistoryEntry) {
      pushState('', {
        ...page.state,
        openModals: [...(page.state.openModals ?? []), modalId],
      })
      hasHistoryEntry = true
    }
  })

  $effect(() => {
    const currentModals = page.state.openModals ?? []
    const isOpen = open
    if (modalId && hasHistoryEntry) {
      const isInHistory = currentModals.includes(modalId)

      if (!isInHistory) {
        hasHistoryEntry = false
        if (isOpen) {
          open = false
          ondismissed?.()
        }
      } else if (!isOpen) {
        clearHistoryEntry()
      }
    }
  })

  onDestroy(() => {
    // Action completion and navigation can unmount a modal without onclose.
    // Clear only this modal's marker on the current entry; going Back here
    // could undo the action's navigation or dismiss a newer dialog.
    if (!hasHistoryEntry) return
    const currentModals = page.state.openModals ?? []
    if (!currentModals.includes(modalId)) return
    replaceState('', {
      ...page.state,
      openModals: currentModals.filter((id) => id !== modalId),
    })
  })

  function onclose() {
    open = false
    clearHistoryEntry()
    ondismissed?.()
  }

  function clearHistoryEntry() {
    if (!hasHistoryEntry) return
    const currentModals = page.state.openModals ?? []
    if (!currentModals.includes(modalId)) {
      hasHistoryEntry = false
      return
    }

    if (currentModals.at(-1) === modalId) history.back()
    else {
      replaceState('', {
        ...page.state,
        openModals: currentModals.filter((id) => id !== modalId),
      })
    }
    hasHistoryEntry = false
  }

  function onkeydown(event: KeyboardEvent) {
    const topmostModal = (page.state.openModals ?? []).at(-1)
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      !dismissable ||
      !open ||
      topmostModal !== modalId
    )
      return

    event.preventDefault()
    event.stopPropagation()
    onclose()
  }
</script>

<svelte:window {onkeydown} />

<Portal>
  {#if open}
    <!--svelte-ignore a11y_interactive_supports_focus-->
    <!--svelte-ignore  a11y_click_events_have_key_events-->
    <div
      role="dialog"
      aria-label={label ?? title ?? undefined}
      aria-modal="true"
      class={[
        'overflow-hidden fixed top-0 left-0 w-screen h-dvh z-100',
        'flex flex-col items-center justify-center backdrop-blur-xs',
        'bg-black/35 dark:bg-black/55 box-border p-4',
      ]}
      transition:fade|global={{
        duration: motionDuration(100),
      }}
      onclick={(e) => {
        if (dismissable && e.target instanceof Node && !el?.contains(e.target))
          onclose()
      }}
    >
      <div
        bind:this={el}
        {@attach autoHideScrollbar}
        use:trapFocus={true}
        transition:scale|global={{
          start: 0.98,
          easing: expoOut,
          duration: motionDuration(180),
        }}
        class={[
          'w-full raised-surface',
          'rounded-2xl max-w-lg box-border mx-auto overscroll-contain shadow-lg overflow-auto',
          'p-5 flex flex-col gap-2 relative',
          clazz,
        ]}
      >
        {#if dismissable}
          <Button
            class="absolute top-0 right-0 m-2 text-muted"
            color="tertiary"
            size="square-sm"
            onclick={onclose}
            aria-label={closeLabel}
            icon={X}
          ></Button>
        {/if}
        {#if title !== null}
          <h1 class={['surface-title', dismissable && 'pr-8']}>
            {#if customTitle}
              {@render customTitle?.()}
            {:else if title}
              {title}
            {/if}
          </h1>
        {/if}
        {@render children?.()}
        {#if action}
          <div class="mt-2 flex w-full">
            {#if actions}{@render actions({ action })}{:else}
              <Button
                class="w-full"
                onclick={() => {
                  onaction?.()
                  onclose()
                }}
                color="primary"
                size="lg"
                rounding="xl"
              >
                {action}
              </Button>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  {/if}
</Portal>
