// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    url: new URL('http://localhost/explore/communities'),
    route: { id: '/explore/communities' },
    params: {},
    data: { query: '' },
    state: {},
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  replaceState: vi.fn(),
}))
const svelteClientEntry = async (subpath: string): Promise<unknown> => {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */
    require_.resolve('svelte/package.json').replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)

let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let svelte: typeof import('svelte')

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  svelte = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await svelte.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.unstubAllGlobals()
})

async function mountLayout(
  communityCreation: 'allowed' | 'denied' | 'unknown',
) {
  const Layout = (await import('./+layout.svelte')).default
  mounted = svelte.mount(Layout, {
    target,
    intro: false,
    props: {
      data: { sort: 'popular', query: '', communityCreation },
      children: svelte.createRawSnippet(() => ({
        render: () => '<span></span>',
      })),
    } as never,
  })
  svelte.flushSync()
}

const createCommunityLink = () =>
  target.querySelector<HTMLAnchorElement>('a[href="/create/community"]')

describe('explore layout', () => {
  it('keeps discovery sorting without a second query field', async () => {
    await mountLayout('allowed')
    expect(target.querySelector('[name="sort"]')).not.toBeNull()
    expect(target.querySelector('input[name="q"]')).toBeNull()
  })

  it('offers a "Create community" link to a viewer who may create communities', async () => {
    await mountLayout('allowed')
    const link = createCommunityLink()
    expect(
      link?.getAttribute('aria-label') ?? link?.getAttribute('title'),
    ).toBe('Create community')
    expect(link?.closest('h1')).toBeNull()
  })

  it.each(['denied', 'unknown'] as const)(
    'offers no create link when the permission is %s',
    async (communityCreation) => {
      await mountLayout(communityCreation)
      expect(createCommunityLink()).toBeNull()
    },
  )
})
