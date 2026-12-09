// A reactive stand-in for `$app/state`: assigning `page.url` re-renders
// readers the way a client navigation does.
import { SvelteURL } from 'svelte/reactivity'

export const page = $state<{
  url: URL
  state: { openModals?: string[] }
  data: Record<string, unknown>
  params: Record<string, string>
  route: { id: string | null }
  status: number
}>({
  url: new SvelteURL('http://localhost/'),
  state: {},
  data: {},
  params: {},
  route: { id: null },
  status: 200,
})

export const navigating = $state<{ to: { url: URL } | null }>({ to: null })
