// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  ModeratedPost,
  ModerationSubjectState,
  PostView,
  PostViewUnion,
  ThreadViewComment,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import english from '$lib/app/state/i18n/en.json'

// Mirrors the post page's restore/remove tests (../../restore.browser.test.ts,
// ../../remove.browser.test.ts): the comment permalink page treats a removed
// post like the post page does (user decision 2026-11-14).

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
      'http://localhost/c/gardening/post/author.test/3restore/comment/commenter.test/focus',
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
  meta: { profile: 'reader' },
  current: {
    type: 'authenticated',
    did: 'did:plc:reader',
    handle: 'reader.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
const apiMocks = vi.hoisted(() => ({
  getPost: vi.fn<CovesClient['getPost']>(),
  getComments: vi.fn<CovesClient['getComments']>(),
  getSubjectState: vi.fn<CovesClient['getSubjectState']>(),
  restoreContent: vi.fn<CovesClient['restoreContent']>(),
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
import { unavailablePosts } from '$lib/feature/post/unavailable-posts.svelte'
import { feeds } from '$lib/feature/feeds/feed.svelte'
import CommentPage from './+page.svelte'

const postUri =
  'at://did:plc:author/social.coves.community.postv2/3restore' as AtUri
const commenterDid = 'did:plc:commenter' as DID
const focusedUri =
  'at://did:plc:commenter/social.coves.community.comment/focus' as AtUri
const community = {
  did: 'did:plc:community' as DID,
  handle: 'gardening' as Handle,
  name: 'gardening',
  displayName: 'The Garden Club',
}
const livePost: PostView = {
  uri: postUri,
  cid: 'bafylive' as CID,
  rkey: '3restore',
  indexedAt: '2026-10-01T00:00:00Z',
  createdAt: '2026-10-01T00:00:00Z',
  author: { did: 'did:plc:author' as DID, handle: 'author.test' as Handle },
  community,
  record: {
    $type: 'social.coves.community.post',
    author: 'did:plc:author' as DID,
    community: 'did:plc:community' as DID,
    title: 'Live post title',
    content: 'Live post body',
    createdAt: '2026-10-01T00:00:00Z',
  },
  viewer: { saved: false, moderation: ['remove', 'label'] },
  stats: { upvotes: 0, downvotes: 0, score: 0, commentCount: 1 },
}
const moderatedPost: ModeratedPost = {
  $type: 'social.coves.community.post.defs#moderatedPost',
  uri: postUri,
  moderation: {
    state: 'removed',
    sources: [
      { authorityDid: 'did:plc:instance' as DID, scope: { kind: 'instance' } },
    ],
  },
  community,
  viewer: { moderation: ['restore'] },
}
const removedState: ModerationSubjectState = {
  subject: postUri,
  version: 'removed-version',
  recordState: 'present',
  moderation: { state: 'removed' },
  localRemoval: {
    serviceDid: 'did:web:coves.test' as DID,
    actionId: 'post-action-1',
  },
}
const clearedState: ModerationSubjectState = {
  ...removedState,
  version: 'restored-version',
  moderation: { state: 'clear' },
  localRemoval: undefined,
}
const parentCommentUri =
  'at://did:plc:other/social.coves.community.comment/parent' as AtUri
const focusedComment: ThreadViewComment = {
  comment: {
    uri: focusedUri,
    cid: 'bafyfocus' as CID,
    createdAt: '2026-10-01T00:01:00Z',
    indexedAt: '2026-10-01T00:01:00Z',
    author: { did: commenterDid, handle: 'commenter.test' as Handle },
    post: { uri: postUri, cid: 'bafylive' as CID },
    parent: { uri: parentCommentUri, cid: 'bafyparent' as CID },
    record: {
      $type: 'social.coves.community.comment' as const,
      content: 'Focused reply',
      reply: {
        root: { uri: postUri, cid: 'bafylive' as CID },
        parent: { uri: parentCommentUri, cid: 'bafyparent' as CID },
      },
      createdAt: '2026-10-01T00:01:00Z',
    },
    stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
  },
  replies: [],
}
const commentParams = {
  post: postUri,
  parentRkey: 'focus',
  sort: 'hot',
  depth: 5,
  limit: 50,
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']>[]

beforeEach(async () => {
  pageState.openModals = []
  for (const value of [
    english.post.unavailable.moderated,
    english.post.unavailable.notFound,
    english.post.unavailable.removedTitle,
    english.post.actions.more.label,
    english.moderation.adminAction.restore.menu,
    english.moderation.adminAction.remove.menu,
    english.comment.permalink.single,
  ])
    expect(value).toEqual(expect.any(String))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  apiMocks.getPost.mockReset()
  apiMocks.getComments
    .mockReset()
    .mockResolvedValue({ post: livePost, comments: [focusedComment] })
  apiMocks.getSubjectState
    .mockReset()
    .mockResolvedValue({ state: removedState })
  apiMocks.restoreContent
    .mockReset()
    .mockResolvedValue({ outcome: 'applied', state: clearedState })
  toast.mockReset()
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  document.body.appendChild(target)
  mounted = []
}, 30_000)

afterEach(async () => {
  for (const component of mounted)
    await client.unmount(component, { outro: false })
  target.remove()
  feeds.clear()
  unavailablePosts.clear()
  modals.adminAction = { open: false, request: undefined }
  vi.unstubAllGlobals()
})

function communityText(): string {
  return english.post.unavailable.community.replace(
    '{{default}}',
    'The Garden Club',
  )
}

function mount(value: Record<string, unknown>) {
  const data = { data: new ReactiveState<Record<string, unknown>>(value) }
  const props = new ReactiveState<unknown>(data)
  mounted.push(
    client.mount(CommentPage, {
      target,
      intro: false,
      props: {
        get data() {
          return props.value as ComponentProps<typeof CommentPage>['data']
        },
      },
    }),
  )
  client.flushSync()
  return {
    data,
    navigate(next: unknown) {
      props.value = next
      client.flushSync()
    },
  }
}

const params = { postUri, commenterDid, comments: commentParams }

function mountServerTombstone() {
  const page = mount({
    unavailable: 'moderated',
    community,
    moderation: ['restore'],
    comments: Promise.resolve([]),
    params,
  })
  expectTombstone()
  return page
}

async function mountLive() {
  const page = mount({
    post: { ...livePost },
    comments: Promise.resolve([focusedComment]),
    focused: {
      uri: focusedUri,
      rkey: 'focus',
      parentUri: parentCommentUri,
    },
    commentAuthor: focusedComment.comment.author,
    params,
  })
  await vi.waitFor(() => {
    client.flushSync()
    expect(target.textContent).toContain('Focused reply')
  })
  expect(target.textContent).toContain('Live post title')
  expect(target.textContent).toContain(english.comment.permalink.single)
  return page
}

function expectTombstone(reason = english.post.unavailable.moderated): void {
  expect(target.textContent).toContain(reason)
  expect(target.textContent).not.toContain('Live post title')
  expect(target.textContent).not.toContain('Focused reply')
  expect(target.textContent).not.toContain(english.comment.permalink.single)
}

async function expectRestoredThread(): Promise<void> {
  await vi.waitFor(() => {
    client.flushSync()
    expect(target.textContent).toContain('Live post title')
    expect(target.textContent).toContain('Focused reply')
  })
  expect(target.textContent).not.toContain(english.post.unavailable.moderated)
  expect(target.textContent).toContain(english.comment.permalink.single)
  const context = [...target.querySelectorAll<HTMLAnchorElement>('a')].find(
    (anchor) =>
      anchor.textContent?.trim() === english.comment.permalink.context,
  )
  expect(context, 'the restored thread links to its context').toBeDefined()
  expect(apiMocks.getComments).toHaveBeenCalledWith(commentParams)
}

function menuItems(): HTMLButtonElement[] {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button[role="menuitem"]',
    ),
  ]
}

async function chooseMenuItem(label: string) {
  const trigger = target.querySelector<HTMLButtonElement>(
    `button[title="${english.post.actions.more.label}"]`,
  )
  expect(trigger, 'the page has a post actions menu trigger').not.toBeNull()
  trigger?.click()
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems().map((item) => item.textContent?.trim())).toContain(label)
  })
  menuItems()
    .find((item) => item.textContent?.trim() === label)
    ?.click()
  client.flushSync()
  const request = modals.adminAction.request
  if (!request) throw new Error(`${label} opened no admin action request`)
  return request
}

async function chooseRestore() {
  const request = await chooseMenuItem(
    english.moderation.adminAction.restore.menu,
  )
  if (request.mode !== 'restore') throw new Error('Expected a Restore request')
  return request
}

describe('comment permalink page with an unavailable post', () => {
  it('shows the unavailable card, not the thread, for a server tombstone', () => {
    mountServerTombstone()
    expect(target.querySelector('h1')?.textContent).toContain(
      english.post.unavailable.removedTitle,
    )
    expect(target.textContent).toContain(communityText())
    expect(document.title).toBe(english.post.unavailable.removedTitle)
  })

  it('removing the post from its menu replaces the post and the focused thread with the card', async () => {
    await mountLive()
    apiMocks.getPost.mockResolvedValueOnce(moderatedPost as PostViewUnion)
    const request = await chooseMenuItem(
      english.moderation.adminAction.remove.menu,
    )
    expect(request.mode).toBe('remove')
    if (request.mode !== 'remove') return
    const refreshed = await request.refresh(request.subject)
    request.onSettled({
      code: 'Applied',
      item: refreshed,
      result: { outcome: 'applied', state: removedState },
    })
    client.flushSync()
    expectTombstone()
    expect(target.textContent).toContain(communityText())
    expect(document.title).toBe(english.post.unavailable.removedTitle)
  })

  it.each([
    { case: 'server tombstone', source: 'server' as const },
    { case: 'post removed on this page', source: 'hidden-live' as const },
  ])(
    'restoring a $case brings back the post and reloads the focused thread',
    async ({ source }) => {
      if (source === 'server') mountServerTombstone()
      else {
        await mountLive()
        unavailablePosts.set(postUri, {
          kind: 'unavailable',
          reason: 'moderated',
          community,
          moderation: ['restore'],
        })
        client.flushSync()
        expectTombstone()
      }
      apiMocks.getComments.mockClear()
      const request = await chooseRestore()
      expect(request.subject).toEqual({ kind: 'post', uri: postUri })
      request.onSettled({
        code: 'Applied',
        item: { kind: 'live', post: livePost },
        result: { outcome: 'applied', state: clearedState },
      })
      await expectRestoredThread()
      expect(unavailablePosts.has(postUri)).toBe(false)
    },
  )

  it('a restore whose re-read is still unavailable keeps the card', async () => {
    mountServerTombstone()
    const request = await chooseRestore()
    request.onSettled({
      code: 'RestoredStillUnavailable',
      item: { kind: 'unavailable', reason: 'notFound' },
      result: { outcome: 'applied', state: clearedState },
    })
    client.flushSync()
    expectTombstone(english.post.unavailable.notFound)
    expect(apiMocks.getComments).not.toHaveBeenCalled()
  })

  it('a restored post whose focused comment is gone shows the post and the thread failure', async () => {
    mountServerTombstone()
    apiMocks.getComments.mockResolvedValue({ post: livePost, comments: [] })
    const request = await chooseRestore()
    request.onSettled({
      code: 'Applied',
      item: { kind: 'live', post: livePost },
      result: { outcome: 'applied', state: clearedState },
    })
    await vi.waitFor(() => {
      client.flushSync()
      expect(target.textContent).toContain(english.comment.permalink.failed)
    })
    expect(target.textContent).toContain('Live post title')
    expect(target.textContent).not.toContain(english.post.unavailable.moderated)
  })

  it('a restore that settles after navigating to another comment page leaves that page on screen', async () => {
    const page = mountServerTombstone()
    const request = await chooseRestore()
    const otherUri =
      'at://did:plc:author/social.coves.community.postv2/3other' as AtUri
    page.navigate({
      data: new ReactiveState({
        post: {
          ...livePost,
          uri: otherUri,
          rkey: '3other',
          record: { ...livePost.record, title: 'Other post title' },
        },
        comments: Promise.resolve([]),
        focused: { uri: focusedUri, rkey: 'focus' },
        commentAuthor: focusedComment.comment.author,
        params: { ...params, postUri: otherUri },
      }),
    })
    expect(target.textContent).toContain('Other post title')
    apiMocks.getComments.mockClear()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    request.onSettled({
      code: 'Applied',
      item: { kind: 'live', post: livePost },
      result: { outcome: 'applied', state: clearedState },
    })
    client.flushSync()
    await Promise.resolve()
    client.flushSync()
    expect(target.textContent).toContain('Other post title')
    expect(target.textContent).not.toContain('Live post title')
    expect(apiMocks.getComments).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalled()
  })
})
