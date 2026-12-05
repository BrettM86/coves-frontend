// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import type { CovesClient } from '$lib/api/coves/client'
import type { AtUri, CID, ThreadViewComment } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import {
  actAsGroup,
  confirmTombstoneRestore,
  livePost,
  openTombstoneRestore,
  postState,
  postUri,
} from '$lib/feature/post/community-moderation.test-helpers'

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
    url: new URL(
      'http://localhost/c/community.test/post/author.test/one/comment/commenter.test/focus',
    ),
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidate: vi.fn().mockResolvedValue(undefined),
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
  getPost: vi.fn<CovesClient['getPost']>(),
  getComments: vi.fn<CovesClient['getComments']>(),
  getCommunityState: vi.fn<CovesClient['getCommunityState']>(),
  removePost: vi.fn<CovesClient['removePost']>(),
  restorePost: vi.fn<CovesClient['restorePost']>(),
}))
vi.mock('$lib/api/client.svelte', () => ({ coves: () => apiMocks }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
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
vi.mock('svelte/transition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('svelte/transition')>()),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
}))

import { ReactiveState } from '$lib/app/util/reactive.svelte'
import { modals } from '$lib/feature/moderation/moderation.svelte'
import ModerationModals from '$lib/feature/moderation/ModerationModals.svelte'
import { unavailablePosts } from '$lib/feature/post/unavailable-posts.svelte'
import { feeds } from '$lib/feature/feeds/feed.svelte'
import CommentPage from './+page.svelte'

const removedTombstone = "Removed by the community's moderators."
const wait = { timeout: 5_000, interval: 5 }
const commenterDid = 'did:plc:commenter' as DID
const parentUri =
  'at://did:plc:other/social.coves.community.comment/parent' as AtUri
const postRef = { uri: postUri, cid: 'bafypostone' as CID }
const parentRef = { uri: parentUri, cid: 'bafyparent' as CID }
const focusedComment: ThreadViewComment = {
  comment: {
    uri: 'at://did:plc:commenter/social.coves.community.comment/focus' as AtUri,
    cid: 'bafyfocus' as CID,
    createdAt: '2026-10-01T00:01:00Z',
    indexedAt: '2026-10-01T00:01:00Z',
    author: { did: commenterDid, handle: 'commenter.test' as Handle },
    post: postRef,
    parent: parentRef,
    record: {
      $type: 'social.coves.community.comment' as const,
      content: 'Focused reply',
      reply: { root: postRef, parent: parentRef },
      createdAt: '2026-10-01T00:01:00Z',
    },
    stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
  },
  replies: [],
}
const restoredPost = livePost('Restored page post', {
  saved: false,
  communityModeration: ['remove'],
})
const params = {
  postUri,
  commenterDid,
  comments: {
    post: postUri,
    parentRkey: 'focus',
    sort: 'hot',
    depth: 5,
    limit: 50,
  },
}

let target: HTMLDivElement
let modalsTarget: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']>[]

beforeEach(async () => {
  pageState.openModals = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.spyOn(window.history, 'back').mockImplementation(() => {})
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.getActorRoles.mockResolvedValue({
    actor: 'did:plc:moderator' as DID,
    roles: [],
  })
  toast.mockReset()
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  modalsTarget = document.createElement('div')
  document.body.append(target, modalsTarget)
  mounted = []
}, 30_000)
afterEach(async () => {
  for (const component of mounted)
    await client.unmount(component, { outro: false })
  target.remove()
  modalsTarget.remove()
  feeds.clear()
  unavailablePosts.clear()
  modals.adminAction = { open: false, request: undefined }
  modals.communityAction = { open: false, request: undefined }
  // Also closes any slot the authority choice adds, so no dialog leaks on.
  for (const slot of Object.values(modals) as { open: boolean }[]) {
    slot.open = false
  }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('comment permalink page with a community-removed post', () => {
  it('B18: renders the removed tombstone with Restore and restores the post and focused thread', async () => {
    const data = {
      data: new ReactiveState<Record<string, unknown>>({
        unavailable: 'removed',
        communityModeration: ['restore'],
        comments: Promise.resolve([]),
        params,
      }),
    }
    mounted.push(
      client.mount(CommentPage, {
        target,
        intro: false,
        props: { data: data as ComponentProps<typeof CommentPage>['data'] },
      }),
      client.mount(ModerationModals, { target: modalsTarget, intro: false }),
    )
    client.flushSync()
    expect(target.textContent).toContain(removedTombstone)
    expect(target.textContent).not.toContain('Focused reply')

    apiMocks.getCommunityState.mockResolvedValue(postState('removed'))
    apiMocks.restorePost.mockResolvedValue({
      uri: postUri,
      version: 6,
      alreadyApplied: false,
    })
    apiMocks.getPost.mockResolvedValue(restoredPost)
    apiMocks.getComments.mockResolvedValue({
      post: restoredPost,
      comments: [focusedComment],
    })
    await confirmTombstoneRestore(target)

    await vi.waitFor(() => {
      client.flushSync()
      expect(target.textContent).toContain('Restored page post')
      expect(target.textContent).toContain('Focused reply')
    }, wait)
    expect(apiMocks.restorePost).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'at://did:plc:author/social.coves.community.post/one',
      }),
    )
    expect(target.textContent).not.toContain(removedTombstone)
  }, 30_000)
})

describe('authority choice on the comment permalink tombstone', () => {
  function mountPage(value: Record<string, unknown>): void {
    const data = { data: new ReactiveState<Record<string, unknown>>(value) }
    mounted.push(
      client.mount(CommentPage, {
        target,
        intro: false,
        props: { data: data as ComponentProps<typeof CommentPage>['data'] },
      }),
      client.mount(ModerationModals, { target: modalsTarget, intro: false }),
    )
    client.flushSync()
  }

  it('B9: a load-data moderated tombstone with restore in both lists opens the Act as choice', async () => {
    mountPage({
      unavailable: 'moderated',
      community: { did: 'did:plc:community', name: 'Community' },
      moderation: ['restore'],
      communityModeration: ['restore'],
      comments: Promise.resolve([]),
      params,
    })
    expect(target.textContent).not.toContain('Focused reply')

    const dialog = await openTombstoneRestore(target)

    expect(actAsGroup(dialog), 'an Act as group').toBeDefined()
  }, 30_000)

  it('B9: a re-read moderated tombstone with restore in both lists opens the Act as choice', async () => {
    unavailablePosts.set(postUri, {
      kind: 'unavailable',
      reason: 'moderated',
      community: { did: 'did:plc:community' as DID, name: 'Community' },
      moderation: ['restore'],
      communityModeration: ['restore'],
    })
    mountPage({
      post: livePost('Hidden before restore', { saved: false }),
      comments: Promise.resolve([focusedComment]),
      focused: { uri: focusedComment.comment.uri, rkey: 'focus' },
      commentAuthor: focusedComment.comment.author,
      params,
    })
    expect(target.textContent).not.toContain('Hidden before restore')

    const dialog = await openTombstoneRestore(target)

    expect(actAsGroup(dialog), 'an Act as group').toBeDefined()
  }, 30_000)
})
