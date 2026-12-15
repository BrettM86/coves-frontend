// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})
vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({
  env: { PUBLIC_INSTANCE_DOMAIN: 'coves.social' },
}))
const url = vi.hoisted(() => new URL('http://localhost/'))
vi.mock('$app/state', () => ({
  page: { url, state: {} },
}))
const auth = vi.hoisted(() => ({
  profile: {
    current: { type: 'guest' } as {
      type: string
      did?: string
      handle?: string
      instance?: string
    },
    meta: { profile: 'guest' },
    sessionExpired: false,
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => auth)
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

import type { DID } from '$lib/types/atproto'
import { subscribedCommunities } from '$lib/feature/community/subscribed-communities.svelte'
import Sidebar from './Sidebar.svelte'

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  subscribedCommunities.reset()
  url.pathname = '/'
})

const viewers = [
  { viewer: 'guest', current: { type: 'guest' } },
  {
    viewer: 'signed-in',
    current: {
      type: 'authenticated',
      did: 'did:plc:mari',
      handle: 'mari.test',
      instance: 'http://localhost:8081',
    },
  },
]

describe('moderation log navigation', () => {
  it.each(viewers)(
    'C7: $viewer viewer has no moderation log link in the left navigation',
    ({ viewer, current }) => {
      auth.profile.current = current
      auth.profile.meta.profile = viewer
      mounted = client.mount(Sidebar, { target })
      client.flushSync()
      expect(target.querySelector('nav, a')).not.toBeNull()
      expect(target.querySelector('a[href="/modlog"]')).toBeNull()
    },
  )
})

describe('Help & feedback navigation', () => {
  it.each(viewers)(
    'selects the App link on /c/coves for a $viewer viewer',
    ({ viewer, current }) => {
      auth.profile.current = current
      auth.profile.meta.profile = viewer
      url.pathname = '/c/coves'
      mounted = client.mount(Sidebar, { target })
      client.flushSync()

      const help = target.querySelector('a[href="/c/coves"]')
      expect(help?.textContent?.trim()).toBe('Help & feedback')
      expect(help?.getAttribute('aria-current')).toBe('page')
      expect(help?.previousElementSibling?.getAttribute('href')).toBe('/theme')
      expect(help?.nextElementSibling?.getAttribute('href')).toBe('/legal')
    },
  )

  it.each([
    ['/c/coves', true],
    ['/c/coves/post/mari.test/abc', false],
  ] as const)(
    'marks only the exact Help destination current on %s for subscribers',
    async (pathname, current) => {
      const viewer = viewers[1]
      auth.profile.current = viewer.current
      auth.profile.meta.profile = viewer.viewer
      url.pathname = pathname
      const owner = viewer.current.did as DID
      await subscribedCommunities.load(
        { listCommunities: async () => ({ communities: [] }) },
        owner,
      )
      subscribedCommunities.remember(
        {
          did: 'did:plc:coves' as DID,
          name: 'coves',
          origin: 'coves.social',
          viewer: { subscribed: true },
        },
        owner,
      )
      mounted = client.mount(Sidebar, { target, intro: false })
      client.flushSync()

      const links = target.querySelectorAll('a[href="/c/coves"]')
      expect(links).toHaveLength(2)
      expect(links[0]?.textContent?.trim()).toBe('Help & feedback')
      expect(links[1]?.closest('#sidebar-communities')).not.toBeNull()
      expect([...target.querySelectorAll('a[aria-current="page"]')]).toEqual(
        current ? [links[0]] : [],
      )
    },
  )
})
