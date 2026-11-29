// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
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
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: {
    current: { type: 'guest' },
    meta: { profile: 'guest' },
    sessionExpired: false,
  },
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

import CovesSidebar from './CovesSidebar.svelte'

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

describe('instance sidebar moderation log link', () => {
  it('C7: links the moderation log after Community Guidelines', () => {
    mounted = client.mount(CovesSidebar, { target })
    client.flushSync()
    const guidelines = target.querySelector<HTMLAnchorElement>(
      'a[href="/community-guidelines"]',
    )
    const modlog = target.querySelector<HTMLAnchorElement>('a[href="/modlog"]')
    expect(guidelines).not.toBeNull()
    expect(modlog).not.toBeNull()
    expect(modlog?.textContent?.trim()).toBe('Moderation log')
    if (!guidelines || !modlog) return
    expect(
      guidelines.compareDocumentPosition(modlog) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })
})
