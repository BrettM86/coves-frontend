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
    url: new URL(
      'http://localhost/explore/communities?sort=alphabetical&q=news',
    ),
    route: { id: '/explore/communities' },
    params: {},
    data: { query: 'news' },
    state: {},
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  invalidate: vi.fn(),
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

const communities = [1, 2, 3, 4].map((index) => ({
  did: `did:plc:community${index}`,
  name: `community${index}`,
  handle: `c-community${index}.coves.social`,
  subscriberCount: index,
  memberCount: index,
  postCount: index,
}))

async function mountPage(overrides: {
  cursor?: string
  communities?: typeof communities
  error?: string
}) {
  const Page = (await import('./+page.svelte')).default
  mounted = svelte.mount(Page, {
    target,
    intro: false,
    props: {
      data: {
        communities,
        sort: 'alphabetical',
        query: 'news',
        error: undefined,
        cursor: undefined,
        ...overrides,
      },
    } as never,
  })
  svelte.flushSync()
}

function cursorLinkParams(): URLSearchParams[] {
  return [...target.querySelectorAll<HTMLAnchorElement>('a[href]')]
    .map(
      (anchor) =>
        new URL(anchor.getAttribute('href') ?? '', 'http://localhost')
          .searchParams,
    )
    .filter((params) => params.has('cursor'))
}

describe('explore communities page', () => {
  it.each([
    {
      cursor: 'next-1',
      expectedLinks: [{ cursor: 'next-1', sort: 'alphabetical', q: 'news' }],
      expectedNav: true,
    },
    { cursor: undefined, expectedLinks: [], expectedNav: false },
  ])(
    'renders pagination for cursor $cursor',
    async ({ cursor, expectedLinks, expectedNav }) => {
      await mountPage({ cursor })

      const links = cursorLinkParams().map((params) => ({
        cursor: params.get('cursor'),
        sort: params.get('sort'),
        q: params.get('q'),
      }))
      expect(links).toEqual(expectedLinks)
      expect(target.querySelector('nav') !== null).toBe(expectedNav)
    },
  )

  it.each([
    {
      error: 'query-too-long',
      message:
        'Shorten your search to 500 bytes or fewer. Some characters use more than one byte.',
    },
    {
      error: 'invalid-query',
      message: 'Check your search term and try again.',
    },
    { error: 'request-failed', message: 'Search failed.' },
  ])('shows the $error message instead of no results', async (row) => {
    await mountPage({ communities: [], error: row.error })

    const alerts = [...target.querySelectorAll('[role="alert"]')].map(
      (alert) => alert.textContent,
    )
    expect(alerts).toEqual([expect.stringContaining(row.message)])
    expect(target.textContent).not.toContain('No results')
  })
})
