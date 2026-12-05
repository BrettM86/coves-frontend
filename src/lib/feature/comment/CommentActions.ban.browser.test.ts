// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  CommentView,
  CommunityModerationState,
  PostView,
} from '$lib/api/coves/types'
import type { PostLinkRef } from '$lib/feature/post'
import type { DID, Handle } from '$lib/types/atproto'
import {
  communityEntry,
  dialogButton,
  expectDialogClosed,
  menuItemsLabelled,
  openDialog,
} from '../post/community-moderation.test-helpers'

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
    route: { id: '/c/[handle=handle]/post/[owner=actor]/[rkey]' },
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
  banAccount: vi.fn<CovesClient['banAccount']>(),
  getComments: vi.fn<CovesClient['getComments']>(),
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

const communityDid = 'did:plc:communityc' as DID
const bobDid = 'did:plc:bob' as DID
const postUri =
  'at://did:plc:postauthor/social.coves.community.post/one' as AtUri
const commentUri =
  'at://did:plc:bob/social.coves.community.comment/target' as AtUri
const postRef = { uri: postUri, cid: 'bafypostone' as CID }
const post: PostView = {
  ...postRef,
  rkey: 'one',
  indexedAt: '2026-10-01T00:00:00Z',
  createdAt: '2026-10-01T00:00:00Z',
  author: {
    did: 'did:plc:postauthor' as DID,
    handle: 'postauthor.test' as Handle,
  },
  community: { did: communityDid, name: 'communityc' },
}
const postLink: PostLinkRef = {
  uri: postUri,
  community: { did: communityDid, name: 'communityc' },
}

/** A live comment by @bob.local.coves.dev on post P. */
function bobComment(viewer?: CommentView['viewer']): CommentView {
  return {
    uri: commentUri,
    cid: 'bafycommenttarget' as CID,
    author: { did: bobDid, handle: 'bob.local.coves.dev' as Handle },
    createdAt: '2026-10-02T00:00:00Z',
    indexedAt: '2026-10-02T00:00:00Z',
    post: postRef,
    parent: postRef,
    stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
    record: {
      $type: 'social.coves.community.comment',
      content: 'A comment by Bob',
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-10-02T00:00:00Z',
    },
    ...(viewer ? { viewer } : {}),
  }
}

const accountState: CommunityModerationState = {
  community: communityDid,
  subject: bobDid,
  kind: 'account',
  version: 7,
}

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
  apiMocks.getActorRoles
    .mockReset()
    .mockResolvedValue({ actor: 'did:plc:moderator' as DID, roles: [] })
  apiMocks.getCommunityState.mockReset()
  apiMocks.banAccount.mockReset()
  apiMocks.getComments.mockReset()
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  modalsTarget = document.createElement('div')
  document.body.append(target, modalsTarget)
}, 30_000)

afterEach(async () => {
  await unmountAll()
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  modals.adminAction = { open: false, request: undefined }
  modals.communityAction = { open: false, request: undefined }
  // Also closes any slot the authority choice adds, so no dialog leaks on.
  for (const slot of Object.values(modals) as { open: boolean }[]) {
    slot.open = false
  }
  target.remove()
  modalsTarget.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function unmountAll(): Promise<void> {
  const components = mounted
  mounted = []
  for (const component of components) {
    await client.unmount(component, { outro: false })
  }
  target.replaceChildren()
  modalsTarget.replaceChildren()
}

async function mountComment(
  initialComment: CommentView,
  linkedPost?: PostLinkRef,
): Promise<void> {
  await unmountAll()
  const Harness = (await import('./CommentActions.test-harness.svelte')).default
  const ModerationModals = (
    await import('$lib/feature/moderation/ModerationModals.svelte')
  ).default
  mounted.push(
    client.mount(Harness, {
      target,
      props: { initialComment, post: linkedPost },
      intro: false,
    }),
    client.mount(ModerationModals, { target: modalsTarget, intro: false }),
  )
  client.flushSync()
}

function openMenuElement(): Element | undefined {
  return [...document.body.querySelectorAll('.portal-mount')].find((element) =>
    element.querySelector('[role="menuitem"]'),
  )
}

async function openMenu(): Promise<Element> {
  const trigger = target.querySelector<HTMLButtonElement>(
    'button[title="Actions"]',
  )
  if (!trigger) throw new Error('Missing comment actions menu trigger')
  trigger.click()
  return await vi.waitFor(
    () => {
      client.flushSync()
      const menu = openMenuElement()
      if (!menu?.textContent?.includes('Report')) {
        throw new Error('Menu not open')
      }
      return menu
    },
    { timeout: 5_000, interval: 5 },
  )
}

describe('ban from the comment menu', () => {
  it('B8: bans the comment author in the post community and shows the re-read comment', async () => {
    const { feeds } = await import('$lib/feature/feeds/feed.svelte')
    feeds.set('/c/[handle=handle]/post/[owner=actor]/[rkey]', {} as never)
    apiMocks.getCommunityState.mockResolvedValue(accountState)
    apiMocks.banAccount.mockResolvedValue({
      uri: 'at://did:plc:communityc/social.coves.community.ban/ban1' as AtUri,
      version: 8,
      alreadyApplied: false,
    })
    apiMocks.getComments.mockResolvedValue({
      post,
      comments: [{ comment: bobComment({ communityModeration: ['remove'] }) }],
    })
    await mountComment(
      bobComment({ communityModeration: ['remove', 'ban-author'] }),
      postLink,
    )

    communityEntry(await openMenu(), 'Ban author').click()
    const dialog = await openDialog('Ban from community')
    expect(dialog.textContent).toContain('@bob.local.coves.dev')
    dialogButton(dialog, 'Ban').click()

    await vi.waitFor(
      () =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'success',
            content: 'Banned @bob.local.coves.dev from the community.',
          }),
        ),
      { timeout: 5_000, interval: 5 },
    )
    expect(apiMocks.getCommunityState).toHaveBeenCalledWith({
      subject: 'did:plc:bob',
      community: 'did:plc:communityc',
    })
    expect(apiMocks.banAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'did:plc:bob',
        community: 'did:plc:communityc',
      }),
    )
    await expectDialogClosed('Ban from community')
    expect(feeds.size).toBe(0)
    expect(apiMocks.getComments).toHaveBeenCalled()
    const menu = await openMenu()
    expect(menuItemsLabelled(menu, 'Ban author')).toEqual([])
    expect(menuItemsLabelled(menu, 'Remove')).toHaveLength(1)
  }, 30_000)

  it('B8: a ban whose comment re-read fails closes, clears feeds and warns', async () => {
    const { feeds } = await import('$lib/feature/feeds/feed.svelte')
    feeds.set('/c/[handle=handle]/post/[owner=actor]/[rkey]', {} as never)
    apiMocks.getCommunityState.mockResolvedValue(accountState)
    apiMocks.banAccount.mockResolvedValue({
      uri: 'at://did:plc:communityc/social.coves.community.ban/ban1' as AtUri,
      version: 8,
      alreadyApplied: false,
    })
    apiMocks.getComments.mockRejectedValue(new TypeError('network down'))
    await mountComment(
      bobComment({ communityModeration: ['remove', 'ban-author'] }),
      postLink,
    )

    communityEntry(await openMenu(), 'Ban author').click()
    dialogButton(await openDialog('Ban from community'), 'Ban').click()

    await vi.waitFor(
      () =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'warning',
            content:
              'Banned @bob.local.coves.dev, but the view could not refresh.',
          }),
        ),
      { timeout: 5_000, interval: 5 },
    )
    await expectDialogClosed('Ban from community')
    expect(feeds.size).toBe(0)
  }, 30_000)

  it('labels a removed-comment placeholder author by DID, not @handle.invalid', async () => {
    apiMocks.getCommunityState.mockResolvedValue(accountState)
    apiMocks.banAccount.mockResolvedValue({
      uri: 'at://did:plc:communityc/social.coves.community.ban/ban2' as AtUri,
      version: 8,
      alreadyApplied: false,
    })
    const placeholder = (viewer: CommentView['viewer']): CommentView => ({
      ...bobComment(viewer),
      author: { did: bobDid, handle: 'handle.invalid' as Handle },
      record: null,
      isDeleted: true,
      deletionReason: 'moderator',
      deletedAt: '2026-10-03T00:00:00Z',
      moderation: {
        state: 'removed',
        sources: [
          {
            authorityDid: communityDid,
            scope: { kind: 'community', communityDid },
          },
        ],
      },
    })
    apiMocks.getComments.mockResolvedValue({
      post,
      comments: [
        { comment: placeholder({ communityModeration: ['restore'] }) },
      ],
    })
    await mountComment(
      placeholder({ communityModeration: ['restore', 'ban-author'] }),
      postLink,
    )

    communityEntry(await openMenu(), 'Ban author').click()
    const dialog = await openDialog('Ban from community')
    expect(dialog.textContent).toContain(
      'did:plc:bob will be banned from this community.',
    )
    expect(dialog.textContent).not.toContain('handle.invalid')
    dialogButton(dialog, 'Ban').click()

    await vi.waitFor(
      () =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'success',
            content: 'Banned did:plc:bob from the community.',
          }),
        ),
      { timeout: 5_000, interval: 5 },
    )
  }, 30_000)
})
