import { on } from 'svelte/events'

export function autoHideScrollbar(element: HTMLElement) {
  let timer: ReturnType<typeof setTimeout>

  function hide() {
    element.dataset.scrollbar = 'idle'
  }

  function show() {
    if (element.dataset.scrollbar !== 'active') {
      element.dataset.scrollbar = 'active'
    }
    clearTimeout(timer)
    timer = setTimeout(hide, 1000)
  }

  hide()
  const stop = [
    on(element, 'pointermove', show),
    on(element, 'scroll', show),
    on(element, 'focusin', show),
  ]

  return () => {
    clearTimeout(timer)
    for (const unsubscribe of stop) unsubscribe()
    delete element.dataset.scrollbar
  }
}
