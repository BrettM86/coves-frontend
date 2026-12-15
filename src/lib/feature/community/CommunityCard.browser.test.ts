// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import type { CommunityRef } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: { state: {}, url: new URL('http://localhost/') },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  invalidateAll: vi.fn(),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
}))
const loadThreadSidebar = vi.hoisted(() => vi.fn())
vi.mock('./thread-sidebar', () => ({ loadThreadSidebar }))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => ({}),
}))
async function svelteClientEntry(subpath: string): Promise<unknown> {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */ require_
      .resolve('svelte/package.json')
      .replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)

const garden = { did: 'did:plc:garden' as DID, name: 'garden' }
const books = { did: 'did:plc:books' as DID, name: 'books' }
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
afterEach(async () => {
  if (mounted) await (await import('svelte')).unmount(mounted)
  mounted = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  loadThreadSidebar.mockReset()
})

async function mountCard(desktop = true) {
  const media = Object.assign(new EventTarget(), { matches: desktop })
  vi.stubGlobal('matchMedia', () => media)
  const { SvelteMap } = await import('svelte/reactivity')
  const { mount, flushSync } = await import('svelte')
  const CommunityCard = (await import('./CommunityCard.svelte')).default
  const current = new SvelteMap<string, CommunityRef>([['ref', garden]])
  mounted = mount(CommunityCard, {
    target: document.body,
    intro: false,
    props: {
      hydrate: true,
      get community() {
        return current.get('ref') ?? garden
      },
    },
  })
  flushSync()
  return {
    media,
    navigate(ref: CommunityRef) {
      current.set('ref', ref)
      flushSync()
    },
  }
}

it('defers details while mobile and loads once when the sidebar becomes visible', async () => {
  loadThreadSidebar.mockResolvedValue({ community: garden })
  const { media } = await mountCard(false)
  expect(loadThreadSidebar).not.toHaveBeenCalled()
  media.matches = true
  media.dispatchEvent(new Event('change'))
  expect(loadThreadSidebar).toHaveBeenCalledTimes(1)
})

it('does not repeat the lookup for another ref to the same DID', async () => {
  loadThreadSidebar.mockResolvedValue({ community: garden })
  const { navigate } = await mountCard()
  navigate({ ...garden })
  expect(loadThreadSidebar).toHaveBeenCalledTimes(1)
})

it('ignores late details from a previous community', async () => {
  const pending = Promise.withResolvers<{ community: CommunityRef }>()
  loadThreadSidebar
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ community: { ...books, name: 'library' } })
  const { navigate } = await mountCard()
  navigate(books)
  const { tick } = await import('svelte')
  await tick()
  expect(document.body.textContent).toContain('library')
  pending.resolve({ community: garden })
  await tick()
  expect(document.body.textContent).toContain('library')
  expect(document.body.textContent).not.toContain('garden')
})
