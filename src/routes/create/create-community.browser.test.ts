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
    url: new URL('http://localhost/create/community'),
    route: { id: '/create/community' },
    params: {},
    data: {},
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
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ createCommunity: vi.fn() }),
}))

let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let svelte: typeof import('svelte')

beforeEach(async () => {
  vi.stubGlobal('__VERSION__', 'test')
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

type CommunityCreation = 'allowed' | 'denied' | 'unknown'

async function mountLayout(communityCreation: CommunityCreation) {
  const Layout = (await import('./+layout.svelte')).default
  mounted = svelte.mount(Layout, {
    target,
    intro: false,
    props: {
      data: { communityCreation },
      children: svelte.createRawSnippet(() => ({
        render: () => '<span></span>',
      })),
    } as never,
  })
  svelte.flushSync()
}

async function mountCreateCommunity(communityCreation: CommunityCreation) {
  const Page = (await import('./community/+page.svelte')).default
  mounted = svelte.mount(Page, {
    target,
    intro: false,
    props: { data: { communityCreation } } as never,
  })
  svelte.flushSync()
}

const communityTab = () =>
  target.querySelector<HTMLAnchorElement>('a[href="/create/community"]')

describe('create layout tabs', () => {
  it('offers a Community tab to a viewer who may create communities', async () => {
    await mountLayout('allowed')
    expect(communityTab()?.textContent?.trim()).toBe('Community')
  })

  it.each(['denied', 'unknown'] as const)(
    'hides the Community tab when the permission is %s',
    async (communityCreation) => {
      await mountLayout(communityCreation)
      expect(communityTab()).toBeNull()
    },
  )
})

describe('create community page', () => {
  it('shows the community form to a viewer who may create communities', async () => {
    await mountCreateCommunity('allowed')
    expect(target.querySelector('form input')).not.toBeNull()
  })

  it('shows the community form when the permission is unknown', async () => {
    await mountCreateCommunity('unknown')
    expect(target.querySelector('form input')).not.toBeNull()
  })

  it('keeps the typed name when the permission becomes unknown', async () => {
    const Switch = (
      await import('./CreateCommunityPermissionSwitch.test.svelte')
    ).default
    const harness = svelte.mount(Switch, {
      target,
      intro: false,
      props: { initial: 'allowed' },
    })
    mounted = harness
    svelte.flushSync()
    const input = target.querySelector<HTMLInputElement>('form input')
    if (!input) throw new Error('Missing community name input')
    input.value = 'orchids'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    svelte.flushSync()

    harness.setCommunityCreation('unknown')
    svelte.flushSync()

    expect(target.querySelector<HTMLInputElement>('form input')?.value).toBe(
      'orchids',
    )
  })

  it('introduces the page to a viewer who may create communities', async () => {
    await mountCreateCommunity('allowed')
    const headings = [...target.querySelectorAll('h1, h2')].map((heading) =>
      heading.textContent?.trim(),
    )
    expect(headings).toContain('Create a community')
    expect(target.textContent).toContain(
      "Start a place for people to share and discuss a topic. You'll be its owner.",
    )
  })

  it('asks a guest to sign in, and shows no form', async () => {
    await mountCreateCommunity('denied')
    expect(target.textContent).toContain('You must log in to create content.')
    expect(target.textContent).not.toContain(
      'Community creation is limited to instance admins right now.',
    )
    expect(target.querySelector('form input')).toBeNull()
  })
})
