<script lang="ts" module>
  // Each open panel's trigger, so a click can be traced back through nested
  // popovers to the panel that opened them.
  const panelTriggers = new WeakMap<Element, Element>()

  function opensFrom(panel: Element | null, owner: HTMLElement): boolean {
    while (panel) {
      const trigger = panelTriggers.get(panel)
      if (!trigger) return false
      if (owner.contains(trigger)) return true
      panel = trigger.closest('[data-popover-panel]')
    }
    return false
  }

  // The most recent click seen on its way down, so a popover opened by a
  // click elsewhere (not on its trigger) can ignore that same click when it
  // bubbles up to the document.
  let latestClick: Event | undefined
  let watchingClicks = false

  function watchClicks(): void {
    if (watchingClicks) return
    watchingClicks = true
    document.addEventListener(
      'click',
      (event) => {
        latestClick = event
      },
      { capture: true },
    )
  }
</script>

<script lang="ts">
  import { motionDuration } from '$lib/ui/kit/util/motion'
  import {
    type Middleware,
    type Placement,
    type Strategy,
    flip,
    offset,
    shift,
  } from '@floating-ui/dom'
  import { Material } from '$lib/ui/kit'
  import { createFloatingActions } from 'svelte-floating-ui'
  import type { Attachment } from 'svelte/attachments'
  import { expoOut } from 'svelte/easing'
  import { scale } from 'svelte/transition'
  import { trapFocus } from 'trap-focus-svelte'
  import Portal from './Portal.svelte'

  interface Props {
    openOnHover?: boolean
    open?: boolean
    autoClose?: boolean
    placement?: Placement
    middleware?: Middleware[]
    strategy?: Strategy
    popoverClass?: string
    target?: import('svelte').Snippet<[Attachment]>
    popover?: import('svelte').Snippet<[boolean]>
    children?: import('svelte').Snippet<[boolean]>
  }

  let {
    openOnHover = false,
    open = $bindable(false),
    autoClose = true,
    placement = 'bottom-start',
    middleware = [offset(6), shift(), flip()],
    strategy = 'fixed',
    popoverClass = '',
    target,
    popover,
    children,
  }: Props = $props()

  let popoverEl = $state<HTMLElement>()
  let triggerEl = $state<HTMLButtonElement>()
  let restoringTriggerFocus = false

  let origins: Record<Placement, string> = {
    bottom: 'top',
    'bottom-end': 'top right',
    'bottom-start': 'top left',
    left: 'left',
    'left-end': 'left',
    'left-start': 'left',
    right: 'right',
    'right-end': 'right',
    'right-start': 'right',
    top: 'bottom',
    'top-end': 'bottom right',
    'top-start': 'bottom',
  }

  // Only `onComputed` is fixed for the lifetime of the component. The
  // positioning options are handed to `floatingContent` as its action argument
  // instead of being baked in here, so a change to any of them re-runs the
  // action's update() with the new values. Baking them in would capture them at
  // init, and createFloatingActions' autoUpdate loop would keep recomputing
  // against that captured config on every scroll and resize.
  const [floatingRef, floatingContent] = createFloatingActions({
    onComputed: ({ placement }) => {
      if (popoverEl) {
        popoverEl.style.transformOrigin = origins[placement]
      }
    },
  })

  const menuAttach: Attachment = (element) => {
    const e = element as HTMLButtonElement
    triggerEl = e

    function toggle(force?: boolean) {
      if (!open && force == false) return

      const newOpen = force ?? !open

      if (!newOpen) {
        e.focus()
      }

      open = newOpen
    }

    const mouseover = () => openOnHover && toggle(true)
    const mouseleave = () => openOnHover && toggle(false)
    const focus = () => openOnHover && !restoringTriggerFocus && toggle(true)
    const focusout = () => openOnHover && toggle(false)
    const click = () => {
      // Safari does not focus a clicked button. The focus trap restores focus
      // to whatever was focused when it opened, so focus the trigger first
      // and closing returns there, however the popover was closed.
      if (!open) focusTrigger()
      toggle()
    }
    e.addEventListener('mouseover', mouseover)
    e.addEventListener('mouseleave', mouseleave)
    e.addEventListener('focus', focus)
    e.addEventListener('focusout', focusout)
    e.addEventListener('click', click)

    floatingRef(e)

    return () => {
      e.removeEventListener('mouseover', mouseover)
      e.removeEventListener('mouseleave', mouseleave)
      e.removeEventListener('focus', focus)
      e.removeEventListener('focusout', focusout)
      e.removeEventListener('click', click)
      if (triggerEl === e) triggerEl = undefined
    }
  }

  function focusTrigger(): void {
    restoringTriggerFocus = true
    triggerEl?.focus()
    restoringTriggerFocus = false
  }

  $effect(() => {
    if (popoverEl && triggerEl) panelTriggers.set(popoverEl, triggerEl)
  })

  // The outside-click listener follows `open`, not the trigger's click, so a
  // popover opened programmatically (Search opens on typing) closes on an
  // outside click too.
  $effect(() => {
    watchClicks()
    if (!open || !autoClose) return

    const openingClick = latestClick
    const clickHandler = (event: Event) => {
      if (event === openingClick) return
      const trigger = triggerEl
      if (!trigger) return

      const target = event.target as Element | null

      // A nested popover renders in its own portal, outside this panel.
      // Clicks inside it belong to it, so they must not close this one too.
      const nested =
        popoverEl != null &&
        opensFrom(target?.closest('[data-popover-panel]') ?? null, popoverEl)

      if (trigger.contains(target) || nested) return
      if (target?.closest("[data-autoclose='false']") != null) return

      trigger.focus()
      open = false
    }

    document.addEventListener('click', clickHandler)
    return () => document.removeEventListener('click', clickHandler)
  })

  function onkeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    open = false
    focusTrigger()
  }

  const keydownAttach: Attachment = (element) => {
    const e = element as HTMLElement
    e.addEventListener('keydown', onkeydown)
    return () => e.removeEventListener('keydown', onkeydown)
  }
</script>

{@render target?.(menuAttach)}

{#if open}
  <Portal class="z-150">
    <div
      transition:scale={{
        duration: motionDuration(150),
        start: 0.95,
        opacity: 0,
        easing: expoOut,
      }}
      class={['z-150', popoverClass]}
      data-popover-panel
      use:floatingContent={{ strategy, placement, middleware }}
      use:trapFocus
      bind:this={popoverEl}
      {@attach keydownAttach}
    >
      {#if popover}
        {@render popover(open)}
      {:else}
        <Material
          elevation="high"
          color="distinct"
          rounding="xl"
          padding="sm"
          class="flex flex-col"
        >
          {@render children?.(open)}
        </Material>
      {/if}
    </div>
  </Portal>
{/if}
