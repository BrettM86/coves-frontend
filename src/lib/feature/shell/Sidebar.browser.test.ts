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
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: { url: new URL('http://localhost/'), state: {} },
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
})

describe('moderation log navigation', () => {
  it.each([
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
  ])(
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
