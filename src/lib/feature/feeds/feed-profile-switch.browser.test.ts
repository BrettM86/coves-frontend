// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'

const { svelteClientEntry } = vi.hoisted(() => ({
  svelteClientEntry: async (subpath: string): Promise<unknown> => {
    const { createRequire } = await import('node:module')
    const require_ = createRequire(import.meta.url)
    return await import(
      /* @vite-ignore */
      require_.resolve('svelte/package.json').replace('package.json', subpath)
    )
  },
}))

vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)

vi.mock('$app/environment', () => ({
  browser: true,
  dev: false,
  building: false,
  version: 'test',
}))

vi.mock('$lib/app/state/auth.svelte', async () => {
  const { SvelteMap } = await import('svelte/reactivity')
  const identities = new SvelteMap<string, string | undefined>([
    ['profile', 'did:plc:a'],
  ])

  return {
    profile: {
      meta: {
        get profile() {
          return identities.get('profile')
        },
        set profile(value: string | undefined) {
          identities.set('profile', value)
        },
      },
    },
  }
})

import { profile } from '$lib/app/state/auth.svelte'
import { feed, feeds } from '$lib/feature/feeds/feed.svelte'
import { unavailablePosts } from '$lib/feature/post/unavailable-posts.svelte'

afterEach(() => {
  feeds.clear()
  unavailablePosts.clear()
})

it('clears cached feeds and unavailable posts when the signed-in profile changes', () => {
  flushSync()

  feed('/explore/communities', async () => ({ communities: [] }))
  unavailablePosts.set('at://did:plc:a/social.coves.community.post/1', {
    kind: 'unavailable',
    reason: 'removed',
  })
  expect(feeds.size).toBe(1)
  expect(unavailablePosts.size).toBe(1)

  flushSync(() => {
    profile.meta.profile = 'did:plc:b'
  })

  expect(feeds.size).toBe(0)
  expect(unavailablePosts.size).toBe(0)
})
