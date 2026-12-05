// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type { PostView, PostViewUnion } from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { DID } from '$lib/types/atproto'
import {
  actAsGroup,
  confirmCommunityRemove,
  confirmChoiceRestoreAs,
  confirmCommunityRestore,
  confirmTombstoneRestore,
  dialogButton,
  dialogButtonLabels,
  livePost,
  openMenu,
  openTombstoneRestore,
  postState,
  postUri,
  sectionLabels,
} from './community-moderation.test-helpers'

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
    url: new URL('http://localhost/c/community.test'),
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
  getCommunityState: vi.fn<CovesClient['getCommunityState']>(),
  removePost: vi.fn<CovesClient['removePost']>(),
  restorePost: vi.fn<CovesClient['restorePost']>(),
  getPost: vi.fn<CovesClient['getPost']>(),
  getSubjectState: vi.fn<CovesClient['getSubjectState']>(),
  restoreContent: vi.fn<CovesClient['restoreContent']>(),
}))
vi.mock('$lib/api/client.svelte', () => ({ coves: () => apiMocks }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
}))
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

const removedTombstone = "Removed by the community's moderators."
const wait = { timeout: 5_000, interval: 5 }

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
  toast.mockReset()
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.getActorRoles.mockResolvedValue({
    actor: 'did:plc:moderator' as DID,
    roles: [],
  })
  const { settings } = await import('$lib/app/state/settings.svelte')
  settings.view = 'cozy'
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  modalsTarget = document.createElement('div')
  document.body.append(target, modalsTarget)
}, 30_000)

afterEach(async () => {
  for (const component of mounted) {
    await client.unmount(component, { outro: false })
  }
  mounted = []
  target.remove()
  modalsTarget.remove()
  const { feeds } = await import('$lib/feature/feeds/feed.svelte')
  feeds.clear()
  const { unavailablePosts } = await import('./unavailable-posts.svelte')
  unavailablePosts.clear()
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  modals.adminAction = { open: false, request: undefined }
  modals.communityAction = { open: false, request: undefined }
  // Also closes any slot the authority choice adds, so no dialog leaks on.
  for (const slot of Object.values(modals) as { open: boolean }[]) {
    slot.open = false
  }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Mounts a one-post feed card and the real moderation modals. */
async function mountFeedCard(post: PostView) {
  const Harness = (await import('./feed/PostFeed.test-harness.svelte')).default
  const ModerationModals = (
    await import('$lib/feature/moderation/ModerationModals.svelte')
  ).default
  const harness = client.mount(Harness, {
    target,
    props: { initialPosts: [{ post }] },
    intro: false,
  })
  mounted.push(
    harness,
    client.mount(ModerationModals, { target: modalsTarget, intro: false }),
  )
  client.flushSync()
  return harness as typeof harness & { currentPosts(): PostView[] }
}

/** Seeds a real cached feed, as a feed route would on first load. */
async function seedFeedCache() {
  const { feed, feeds } = await import('$lib/feature/feeds/feed.svelte')
  feed('/', () => Promise.resolve({ feed: [], params: {} }))
  expect(feeds.has('/')).toBe(true)
  return feeds
}

async function expectToast(type: string, content: string): Promise<void> {
  await vi.waitFor(
    () =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ type, content }),
      ),
    wait,
  )
}

const removedWithRestore: PostViewUnion = {
  uri: postUri,
  removed: true,
  viewer: { saved: false, communityModeration: ['restore'] },
}

describe('community removal from a feed card', () => {
  it('B9: Remove sends removePost and tombstones the card in place with Restore', async () => {
    const feeds = await seedFeedCache()
    apiMocks.getCommunityState.mockResolvedValue(postState('active'))
    apiMocks.removePost.mockResolvedValue({
      uri: postUri,
      version: 5,
      alreadyApplied: false,
    })
    apiMocks.getPost.mockResolvedValue(removedWithRestore)
    await mountFeedCard(
      livePost('A post to moderate', {
        saved: false,
        communityModeration: ['remove'],
      }),
    )

    await confirmCommunityRemove(target)
    await expectToast('success', 'Post removed from the community.')

    expect(apiMocks.removePost).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'at://did:plc:author/social.coves.community.post/one',
      }),
    )
    expect(target.textContent).toContain(removedTombstone)
    expect(target.textContent).not.toContain('A post to moderate')
    expect(feeds.has('/')).toBe(false)
    const menu = await openMenu(target)
    expect(
      [...menu.querySelectorAll('[role="menuitem"]')].map((item) =>
        item.textContent?.trim(),
      ),
    ).toEqual(['Restore'])
  }, 30_000)

  it('B9: a re-read removed post without viewer tokens offers no Restore', async () => {
    apiMocks.getCommunityState.mockResolvedValue(postState('active'))
    apiMocks.removePost.mockResolvedValue({
      uri: postUri,
      version: 5,
      alreadyApplied: false,
    })
    apiMocks.getPost.mockResolvedValue({ uri: postUri, removed: true })
    await mountFeedCard(
      livePost('A post to moderate', {
        saved: false,
        communityModeration: ['remove'],
      }),
    )

    await confirmCommunityRemove(target)
    await expectToast('success', 'Post removed from the community.')

    expect(target.textContent).toContain(removedTombstone)
    expect(target.querySelector('button[title="More actions"]')).toBeNull()
  }, 30_000)

  it.each([
    {
      outcome: 'Applied',
      alreadyApplied: false,
      refreshFails: false,
      type: 'success',
      content: 'Post removed from the community.',
    },
    {
      outcome: 'AlreadyApplied',
      alreadyApplied: true,
      refreshFails: false,
      type: 'success',
      content: 'This post was already removed from the community.',
    },
    {
      outcome: 'AppliedRefreshFailed',
      alreadyApplied: false,
      refreshFails: true,
      type: 'warning',
      content: 'Post removed, but the view could not refresh.',
    },
  ])(
    'B9b: $outcome clears cached feeds, toasts and tombstones the card',
    async ({ alreadyApplied, refreshFails, type, content }) => {
      const feeds = await seedFeedCache()
      apiMocks.getCommunityState.mockResolvedValue(postState('active'))
      apiMocks.removePost.mockResolvedValue({
        uri: postUri,
        version: 5,
        alreadyApplied,
      })
      if (refreshFails) {
        apiMocks.getPost.mockRejectedValue(new TypeError('network down'))
      } else {
        apiMocks.getPost.mockResolvedValue(removedWithRestore)
      }
      await mountFeedCard(
        livePost('A post to moderate', {
          saved: false,
          communityModeration: ['remove'],
        }),
      )

      await confirmCommunityRemove(target)
      await expectToast(type, content)

      expect(feeds.has('/')).toBe(false)
      expect(target.textContent).toContain(removedTombstone)
      expect(target.textContent).not.toContain('A post to moderate')
    },
    30_000,
  )

  it('B10: PostNotFound shows the gone message with only Cancel', async () => {
    apiMocks.getCommunityState.mockResolvedValue(postState('active'))
    apiMocks.removePost.mockRejectedValue(
      new XrpcError(404, 'PostNotFound', 'post not found'),
    )
    await mountFeedCard(
      livePost('A post to moderate', {
        saved: false,
        communityModeration: ['remove'],
      }),
    )

    const dialog = await confirmCommunityRemove(target)
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.textContent).toContain('This post no longer exists.')
    }, wait)
    expect(dialogButtonLabels(dialog)).toEqual(['Cancel'])
  }, 30_000)

  it('B11: Forbidden re-reads the post and the menu drops community Remove', async () => {
    apiMocks.getCommunityState.mockResolvedValue(postState('active'))
    apiMocks.removePost.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not a moderator'),
    )
    apiMocks.getPost.mockResolvedValue(
      livePost('Retitled after re-read', { saved: false }),
    )
    const harness = await mountFeedCard(
      livePost('A post to moderate', {
        saved: false,
        communityModeration: ['remove'],
      }),
    )

    const dialog = await confirmCommunityRemove(target)
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.textContent).toContain(
        'You are no longer a moderator of this community.',
      )
    }, wait)
    expect(apiMocks.getPost).toHaveBeenCalledWith(postUri)
    expect(target.textContent).toContain('Retitled after re-read')
    expect(harness.currentPosts()[0].record?.title).toBe(
      'Retitled after re-read',
    )
    dialogButton(dialog, 'Cancel').click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(document.body.textContent).not.toContain('Remove from community')
    }, wait)

    const menu = await openMenu(target)
    expect(sectionLabels(menu, 'Community moderator actions')).toBeUndefined()
  }, 30_000)
})

describe('community restore from a live feed card', () => {
  it('B12: Restore sends restorePost, applies the live re-read and clears cached feeds', async () => {
    const feeds = await seedFeedCache()
    apiMocks.getCommunityState.mockResolvedValue(postState('removed'))
    apiMocks.restorePost.mockResolvedValue({
      uri: postUri,
      version: 6,
      alreadyApplied: false,
    })
    apiMocks.getPost.mockResolvedValue(
      livePost('Restored and re-read', {
        saved: false,
        communityModeration: ['remove'],
      }),
    )
    const harness = await mountFeedCard(
      livePost('A post to restore', {
        saved: false,
        communityModeration: ['restore'],
      }),
    )

    await confirmCommunityRestore(target)
    await expectToast('success', 'Post restored to the community.')

    expect(apiMocks.restorePost).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'at://did:plc:author/social.coves.community.post/one',
      }),
    )
    expect(target.textContent).toContain('Restored and re-read')
    expect(harness.currentPosts()[0].viewer?.communityModeration).toEqual([
      'remove',
    ])
    expect(feeds.has('/')).toBe(false)
  }, 30_000)
  it('a failed re-read keeps the restored post and drops its community actions', async () => {
    const feeds = await seedFeedCache()
    apiMocks.getCommunityState.mockResolvedValue(postState('removed'))
    apiMocks.restorePost.mockResolvedValue({
      uri: postUri,
      version: 6,
      alreadyApplied: false,
    })
    apiMocks.getPost.mockRejectedValue(new TypeError('network down'))
    const onPostRestored = vi.fn()
    const Post = (await import('./Post.svelte')).default
    const ModerationModals = (
      await import('$lib/feature/moderation/ModerationModals.svelte')
    ).default
    mounted.push(
      client.mount(Post, {
        target,
        props: {
          post: livePost('A post to restore', {
            saved: false,
            communityModeration: ['restore'],
          }),
          onPostRestored,
        },
        intro: false,
      }),
      client.mount(ModerationModals, { target: modalsTarget, intro: false }),
    )
    client.flushSync()

    await confirmCommunityRestore(target)
    await expectToast(
      'warning',
      'Post restored, but the view could not refresh.',
    )

    client.flushSync()
    expect(target.textContent).toContain('A post to restore')
    expect(onPostRestored).not.toHaveBeenCalled()
    expect(feeds.has('/')).toBe(false)
    const menu = await openMenu(target)
    expect(sectionLabels(menu, 'Community moderator actions')).toBeUndefined()
  }, 30_000)
})

describe('community restore from a feed tombstone', () => {
  const restoredPost = livePost('Restored and re-read', {
    saved: false,
    communityModeration: ['remove'],
  })

  async function restoreFromTombstone(
    reread: () => void,
  ): Promise<Map<string, unknown>> {
    const feeds = await seedFeedCache()
    const { unavailablePosts } = await import('./unavailable-posts.svelte')
    unavailablePosts.set(postUri, {
      kind: 'unavailable',
      reason: 'removed',
      communityModeration: ['restore'],
    })
    apiMocks.getCommunityState.mockResolvedValue(postState('removed'))
    apiMocks.restorePost.mockResolvedValue({
      uri: postUri,
      version: 6,
      alreadyApplied: false,
    })
    reread()
    await mountFeedCard(livePost('Hidden before restore', { saved: false }))
    expect(target.textContent).toContain(removedTombstone)

    await confirmTombstoneRestore(target)
    await vi.waitFor(() => {
      client.flushSync()
      expect(apiMocks.restorePost).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: 'at://did:plc:author/social.coves.community.post/one',
        }),
      )
    }, wait)
    return feeds
  }

  it('B14: Restore sends restorePost and the live re-read replaces the tombstone', async () => {
    const feeds = await restoreFromTombstone(() =>
      apiMocks.getPost.mockResolvedValue(restoredPost),
    )
    await expectToast('success', 'Post restored to the community.')

    const { unavailablePosts } = await import('./unavailable-posts.svelte')
    await vi.waitFor(() => {
      client.flushSync()
      expect(target.textContent).toContain('Restored and re-read')
    }, wait)
    expect(target.textContent).not.toContain(removedTombstone)
    expect(unavailablePosts.has(postUri)).toBe(false)
    expect(feeds.has('/')).toBe(false)
  }, 30_000)

  it('B15: a failed re-read leaves a reload prompt and clears cached feeds', async () => {
    const feeds = await restoreFromTombstone(() =>
      apiMocks.getPost.mockRejectedValue(new TypeError('network down')),
    )
    await expectToast(
      'warning',
      'Post restored, but the view could not refresh.',
    )

    await vi.waitFor(() => {
      client.flushSync()
      expect(target.textContent).toContain('Restored. Reload to see it.')
    }, wait)
    expect(target.textContent).not.toContain(removedTombstone)
    expect(feeds.has('/')).toBe(false)
  }, 30_000)

  it('B16: a re-read that is still moderated shows that tombstone and warns', async () => {
    const feeds = await restoreFromTombstone(() =>
      apiMocks.getPost.mockResolvedValue({
        $type: 'social.coves.community.post.defs#moderatedPost',
        uri: postUri,
        moderation: {
          state: 'removed',
          sources: [
            {
              authorityDid: 'did:plc:instance' as DID,
              scope: { kind: 'instance' },
            },
          ],
        },
      }),
    )
    await expectToast(
      'warning',
      'Restored to the community, but it is still removed by a Coves admin.',
    )

    client.flushSync()
    expect(target.textContent).toContain('Removed by server admin.')
    expect(target.textContent).not.toContain(removedTombstone)
    expect(feeds.has('/')).toBe(false)
  }, 30_000)
})

describe('authority choice from a feed tombstone', () => {
  it('B9: a moderated tombstone with restore in both lists opens the Act as choice', async () => {
    const { unavailablePosts } = await import('./unavailable-posts.svelte')
    unavailablePosts.set(postUri, {
      kind: 'unavailable',
      reason: 'moderated',
      moderation: ['restore'],
      communityModeration: ['restore'],
    })
    await mountFeedCard(livePost('Hidden before restore', { saved: false }))
    expect(target.textContent).toContain('Removed by server admin.')

    const dialog = await openTombstoneRestore(target)

    expect(actAsGroup(dialog), 'an Act as group').toBeDefined()
  }, 30_000)
})

describe('restore through the authority choice from a feed tombstone', () => {
  const instanceSource = {
    authorityDid: 'did:plc:instance' as DID,
    scope: { kind: 'instance' as const },
  }

  async function restoreRemovedByBoth(
    authority: 'Community' | 'Coves admin',
    reread: PostViewUnion,
    firstReread?: PostViewUnion,
  ): Promise<void> {
    apiMocks.getCommunityState.mockResolvedValue(postState('removed'))
    apiMocks.restorePost.mockResolvedValue({
      uri: postUri,
      version: 5,
      alreadyApplied: false,
    })
    apiMocks.getSubjectState.mockResolvedValue({
      state: {
        subject: postUri,
        version: 'removed-version',
        recordState: 'present',
        moderation: { state: 'removed' },
        localRemoval: {
          serviceDid: 'did:web:coves.test' as DID,
          actionId: 'a1',
        },
      },
    })
    // The backend reports `clear` after an admin restore even while the
    // community removal still withholds the post.
    apiMocks.restoreContent.mockResolvedValue({
      outcome: 'applied',
      state: {
        subject: postUri,
        version: 'restored-version',
        recordState: 'present',
        moderation: { state: 'clear' },
      },
    })
    apiMocks.getPost.mockResolvedValue(reread)
    if (firstReread) apiMocks.getPost.mockResolvedValueOnce(firstReread)
    const { unavailablePosts } = await import('./unavailable-posts.svelte')
    unavailablePosts.set(postUri, {
      kind: 'unavailable',
      reason: 'moderated',
      moderation: ['restore'],
      communityModeration: ['restore'],
    })
    await mountFeedCard(livePost('Hidden before restore', { saved: false }))

    await confirmChoiceRestoreAs(await openTombstoneRestore(target), authority)
  }

  it('B7: an admin restore whose re-read is the community removal warns that the community still removes it', async () => {
    await restoreRemovedByBoth('Coves admin', removedWithRestore)

    await expectToast(
      'warning',
      'Restored, but it is still removed by the community.',
    )
    await vi.waitFor(() => {
      client.flushSync()
      expect(target.textContent).toContain(removedTombstone)
    }, wait)
  }, 30_000)

  it('B7: an admin restore whose first re-read still shows the lagging community removal shows the live post once the community record catches up', async () => {
    await restoreRemovedByBoth(
      'Coves admin',
      livePost('Restored by the admin', { saved: false }),
      removedWithRestore,
    )

    await expectToast('success', 'Post restored.')
    expect(toast).not.toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining('still removed by'),
      }),
    )
    await vi.waitFor(() => {
      client.flushSync()
      expect(target.textContent).toContain('Restored by the admin')
    }, wait)
    expect(target.textContent).not.toContain(removedTombstone)
  }, 30_000)

  it('B7: a community restore whose re-read is the admin removal warns that a Coves admin still removes it', async () => {
    await restoreRemovedByBoth('Community', {
      $type: 'social.coves.community.post.defs#moderatedPost',
      uri: postUri,
      moderation: { state: 'removed', sources: [instanceSource] },
      viewer: { moderation: ['restore'] },
    })

    await expectToast(
      'warning',
      'Restored to the community, but it is still removed by a Coves admin.',
    )
  }, 30_000)

  it('B7: an admin restore whose re-read is not found warns without naming an authority', async () => {
    await restoreRemovedByBoth('Coves admin', { uri: postUri, notFound: true })

    await expectToast('warning', 'Post restored, but it is still unavailable.')
    expect(toast).not.toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining('still removed by'),
      }),
    )
  }, 30_000)
})
