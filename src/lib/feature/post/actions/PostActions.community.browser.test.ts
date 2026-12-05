// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type { PostView } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import {
  actAsGroup,
  anyDialog,
  checkedAuthority,
  livePost,
  menuItemsLabelled,
  openMenu,
  sectionHeadingOf,
  sectionLabels,
} from '../community-moderation.test-helpers'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
const pageState = vi.hoisted(() => ({ openModals: [] as string[] }))
vi.mock('$app/state', () => ({
  page: {
    state: pageState,
    url: new URL('http://localhost/c/community.test/post/author.test/one'),
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  pushState: (_url: string, next: typeof pageState) =>
    Object.assign(pageState, next),
  replaceState: (_url: string, next: typeof pageState) =>
    Object.assign(pageState, next),
}))
const profile = vi.hoisted(() => ({
  isAuthenticated: true,
  meta: { profile: 'moderator' },
  current: {
    type: 'authenticated',
    did: 'did:plc:moderator',
    handle: 'moderator.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
const apiMocks = vi.hoisted(() => ({
  getActorRoles: vi.fn<CovesClient['getActorRoles']>(),
}))
vi.mock('$lib/api/client.svelte', () => ({ coves: () => apiMocks }))
const svelteClientEntry = async (subpath: string): Promise<unknown> => {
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
vi.mock('svelte/transition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('svelte/transition')>()),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

let target: HTMLDivElement
let modalsTarget: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']>[] = []

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.spyOn(window.history, 'back').mockImplementation(() => {})
  pageState.openModals = []
  apiMocks.getActorRoles
    .mockReset()
    .mockResolvedValue({ actor: 'did:plc:moderator' as DID, roles: [] })
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  modalsTarget = document.createElement('div')
  document.body.append(target, modalsTarget)
}, 30_000)

afterEach(async () => {
  const components = mounted
  mounted = []
  for (const component of components) {
    await client.unmount(component, { outro: false })
  }
  target.remove()
  modalsTarget.remove()
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  // Closes every slot, including any the authority choice adds.
  for (const slot of Object.values(modals) as { open: boolean }[]) {
    slot.open = false
  }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Mounts a one-post feed card and the real moderation modals. */
async function mountFeedCard(post: PostView): Promise<void> {
  const Harness = (await import('../feed/PostFeed.test-harness.svelte')).default
  const ModerationModals = (
    await import('$lib/feature/moderation/ModerationModals.svelte')
  ).default
  mounted.push(
    client.mount(Harness, {
      target,
      props: { initialPosts: [{ post }] },
      intro: false,
    }),
    client.mount(ModerationModals, { target: modalsTarget, intro: false }),
  )
  client.flushSync()
}

describe('community moderator post menu entries', () => {
  it.each([
    {
      name: 'remove token',
      viewer: { saved: false, communityModeration: ['remove'] },
      admin: undefined,
      community: ['Remove'],
    },
    {
      name: 'restore token',
      viewer: { saved: false, communityModeration: ['restore'] },
      admin: undefined,
      community: ['Restore'],
    },
    {
      name: 'admin remove only',
      viewer: { saved: false, moderation: ['remove'] },
      admin: ['Remove'],
      community: undefined,
    },
  ] satisfies {
    name: string
    viewer: PostView['viewer']
    admin: string[] | undefined
    community: string[] | undefined
  }[])(
    'B8: $name shows the matching entries',
    async ({ viewer, admin, community }) => {
      await mountFeedCard(livePost('A post', viewer))

      const menu = await openMenu(target)

      expect(sectionLabels(menu, 'Community moderator actions')).toEqual(
        community,
      )
      expect(sectionLabels(menu, 'Server admin actions')).toEqual(admin)
    },
  )
})

describe('community moderator Ban author entry', () => {
  it.each([
    {
      name: 'remove, restore and ban-author tokens',
      viewer: {
        saved: false,
        communityModeration: ['remove', 'restore', 'ban-author'],
      },
      offered: true,
    },
    {
      name: 'ban-author token only',
      viewer: { saved: false, communityModeration: ['ban-author'] },
      offered: true,
      section: ['Ban author'],
    },
    {
      name: 'remove token only',
      viewer: { saved: false, communityModeration: ['remove'] },
      offered: false,
    },
    {
      name: 'no tokens',
      viewer: undefined,
      offered: false,
    },
  ] satisfies {
    name: string
    viewer: PostView['viewer']
    offered: boolean
    section?: string[]
  }[])(
    'B5: $name offers Ban author in the community section: $offered',
    async ({ viewer, offered, section }) => {
      await mountFeedCard(livePost('A post', viewer))

      const menu = await openMenu(target)

      const items = menuItemsLabelled(menu, 'Ban author')
      if (offered) {
        expect(items, 'exactly one Ban author item').toHaveLength(1)
        const [item] = items
        if (!item) throw new Error('Missing Ban author item')
        expect(sectionHeadingOf(menu, item)).toBe('Community moderator actions')
        if (section) {
          expect(sectionLabels(menu, 'Community moderator actions')).toEqual(
            section,
          )
        }
      } else {
        expect(items, 'no Ban author item').toEqual([])
      }
    },
  )
})

describe('authority choice post menu entries', () => {
  it.each([
    {
      name: 'remove in both lists',
      viewer: {
        saved: false,
        moderation: ['remove'],
        communityModeration: ['remove'],
      },
      heading: undefined,
      choice: true,
    },
    {
      name: 'remove only in moderation',
      viewer: { saved: false, moderation: ['remove'] },
      heading: 'Server admin actions',
      choice: false,
    },
    {
      name: 'remove only in communityModeration',
      viewer: { saved: false, communityModeration: ['remove'] },
      heading: 'Community moderator actions',
      choice: false,
    },
  ] satisfies {
    name: string
    viewer: PostView['viewer']
    heading: string | undefined
    choice: boolean
  }[])(
    'B2: $name shows one Remove item whose modal offers Act as: $choice',
    async ({ viewer, heading, choice }) => {
      await mountFeedCard(livePost('A post', viewer))
      const menu = await openMenu(target)

      const items = menuItemsLabelled(menu, 'Remove')
      expect(items, 'exactly one Remove item').toHaveLength(1)
      const [item] = items
      if (!item) throw new Error('Missing Remove item')
      if (heading) expect(sectionHeadingOf(menu, item)).toBe(heading)

      item.click()
      const dialog = await anyDialog()
      if (choice) {
        expect(actAsGroup(dialog), 'an Act as group').toBeDefined()
      } else {
        expect(actAsGroup(dialog), 'no Act as group').toBeUndefined()
      }
    },
    30_000,
  )

  it("B2: the choice carries the post's community DID", async () => {
    apiMocks.getActorRoles.mockResolvedValue({
      actor: 'did:plc:moderator' as DID,
      roles: [
        {
          community: 'did:plc:community' as DID,
          role: 'moderator',
          createdAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    })
    await mountFeedCard(
      livePost('A post', {
        saved: false,
        moderation: ['remove'],
        communityModeration: ['remove'],
      }),
    )
    const [item, ...extra] = menuItemsLabelled(await openMenu(target), 'Remove')
    expect(extra, 'exactly one Remove item').toEqual([])
    if (!item) throw new Error('Missing Remove item')

    item.click()
    const dialog = await anyDialog()
    await vi.waitFor(
      () => {
        client.flushSync()
        expect(checkedAuthority(dialog)).toBe('Community')
      },
      { timeout: 5_000, interval: 5 },
    )
  }, 30_000)
})
