// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  ModerationSubjectState,
  PostView,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import { XrpcError } from '$lib/api/coves/xrpc'
import english from '$lib/app/state/i18n/en.json'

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
    url: new URL('http://localhost/c/gardening/post/author.test/3restore'),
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
import { feeds, Feed } from '$lib/feature/feeds/feed.svelte'
import AdminActionModal from '$lib/feature/moderation/AdminActionModal.svelte'
import PostPage from './+page.svelte'

const postUri =
  'at://did:plc:author/social.coves.community.postv2/3restore' as AtUri
const legacyUri =
  'at://did:plc:author/social.coves.community.post/3restore' as AtUri
const community = {
  did: 'did:plc:community' as DID,
  handle: 'gardening' as Handle,
  name: 'gardening',
  displayName: 'The Garden Club',
}
const livePost: PostView = {
  uri: postUri,
  cid: 'bafyrestored' as CID,
  rkey: '3restore',
  indexedAt: '2026-10-01T00:00:00Z',
  createdAt: '2026-10-01T00:00:00Z',
  author: { did: 'did:plc:author' as DID, handle: 'author.test' as Handle },
  community,
  record: {
    $type: 'social.coves.community.post',
    author: 'did:plc:author' as DID,
    community: 'did:plc:community' as DID,
    title: 'Restored title',
    content: 'Restored body',
    createdAt: '2026-10-01T00:00:00Z',
  },
  viewer: { saved: false, moderation: ['remove', 'label'] },
  stats: { upvotes: 0, downvotes: 0, score: 0, commentCount: 1 },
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
const comments = {
  post: livePost,
  comments: [
    {
      comment: {
        uri: 'at://did:plc:commenter/social.coves.community.comment/one' as AtUri,
        cid: 'bafycomment' as CID,
        createdAt: '2026-10-01T00:01:00Z',
        indexedAt: '2026-10-01T00:01:00Z',
        author: {
          did: 'did:plc:commenter' as DID,
          handle: 'commenter.test' as Handle,
        },
        post: { uri: postUri, cid: 'bafyrestored' as CID },
        parent: { uri: postUri, cid: 'bafyrestored' as CID },
        record: {
          $type: 'social.coves.community.comment' as const,
          content: 'Existing reply',
          reply: {
            root: { uri: postUri, cid: 'bafyrestored' as CID },
            parent: { uri: postUri, cid: 'bafyrestored' as CID },
          },
          createdAt: '2026-10-01T00:01:00Z',
        },
        stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
      },
    },
  ],
}
const restoreCopy = (
  english.moderation.adminAction
    .restore as typeof english.moderation.adminAction.restore & {
    post?: {
      applied?: string
      unchanged?: string
      stillUnavailable?: string
      refreshFailed?: string
    }
  }
).post
function communityText(): string {
  const template = english.post.unavailable.community
  expect(template).toEqual(expect.any(String))
  return template.replace('{{default}}', 'The Garden Club')
}
let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']>[]
let previousView: 'cozy' | 'compact'

beforeEach(async () => {
  pageState.openModals = []
  for (const value of [
    english.post.unavailable.moderated,
    english.post.unavailable.notFound,
    english.post.actions.more.label,
    english.moderation.adminAction.restore.menu,
    english.moderation.adminAction.reasons.spam,
    english.moderation.adminAction.restore.confirm,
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
  apiMocks.getComments.mockReset().mockResolvedValue(comments)
  apiMocks.getSubjectState
    .mockReset()
    .mockResolvedValue({ state: removedState })
  apiMocks.restoreContent
    .mockReset()
    .mockResolvedValue({ outcome: 'applied', state: clearedState })
  toast.mockReset()
  const { settings } = await import('$lib/app/state/settings.svelte')
  previousView = settings.view
  settings.view = 'cozy'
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
  const { settings } = await import('$lib/app/state/settings.svelte')
  settings.view = previousView
  feeds.clear()
  unavailablePosts.clear()
  modals.adminAction = { open: false, request: undefined }
  vi.unstubAllGlobals()
})

function mountPage(
  source: 'server' | 'hidden-live' = 'server',
  uris: { postUri: AtUri; commentsPost: AtUri } = {
    postUri,
    commentsPost: postUri,
  },
) {
  if (source === 'hidden-live')
    unavailablePosts.set(uris.postUri, {
      kind: 'unavailable',
      reason: 'moderated',
      community,
      moderation: ['restore'],
    })
  const value = {
    ...(source === 'server'
      ? { unavailable: 'moderated', community, moderation: ['restore'] }
      : {
          post: {
            ...livePost,
            record: { ...livePost.record, title: 'Previously visible title' },
          },
        }),
    comments: Promise.resolve({ comments: [] }),
    params: {
      postUri: uris.postUri,
      comments: { post: uris.commentsPost, sort: 'hot', depth: 3, limit: 50 },
      thread: {},
    },
  }
  const data = { data: new ReactiveState<Record<string, unknown>>(value) }
  // SvelteKit hands a reused page a new `data` prop on a same-route navigation.
  const props = new ReactiveState<unknown>(data)
  mounted.push(
    client.mount(PostPage, {
      target,
      intro: false,
      props: {
        get data() {
          return props.value as ComponentProps<typeof PostPage>['data']
        },
      },
    }),
  )
  client.flushSync()
  expect(target.textContent).toContain(english.post.unavailable.moderated)
  expect(target.textContent).toContain(communityText())
  expect(target.querySelector('#comments')).toBeNull()
  return {
    data,
    navigate(next: unknown) {
      props.value = next
      client.flushSync()
    },
  }
}

function menuItems(): HTMLButtonElement[] {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button[role="menuitem"]',
    ),
  ]
}
async function openMenu(): Promise<void> {
  const label = english.post.actions.more.label
  expect(label).toEqual(expect.any(String))
  const trigger = target.querySelector<HTMLButtonElement>(
    `button[title="${label}"]`,
  )
  expect(trigger, 'moderated post has an actions menu trigger').not.toBeNull()
  trigger?.click()
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems().map((item) => item.textContent?.trim())).toContain(
      english.moderation.adminAction.restore.menu,
    )
  })
}
async function chooseRestore() {
  await openMenu()
  const label = english.moderation.adminAction.restore.menu
  expect(label).toEqual(expect.any(String))
  const restore = menuItems().find((item) => item.textContent?.trim() === label)
  expect(restore, 'moderated post has a Restore menu item').toBeDefined()
  restore?.click()
  client.flushSync()
  const request = modals.adminAction.request
  expect(request, 'Restore opens an admin action request').toBeDefined()
  if (!request) throw new Error('Missing Restore request')
  expect(request.mode).toBe('restore')
  if (request.mode !== 'restore') throw new Error('Expected a Restore request')
  return request
}

function copy(
  key: 'applied' | 'unchanged' | 'stillUnavailable' | 'refreshFailed',
): string {
  const value = restoreCopy?.[key]
  expect(value, `en.json moderation.adminAction.restore.post.${key}`).toEqual(
    expect.any(String),
  )
  return value as string
}

function namedButton(scope: ParentNode, label: string): HTMLButtonElement {
  const button = [...scope.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.textContent?.trim() === label,
  )
  expect(button, `button named ${label}`).toBeDefined()
  if (!button) throw new Error(`Missing button ${label}`)
  return button
}

describe('restoring a post on its full page', () => {
  it('B4: opens a URI-only request and submits the selected reason through the real modal', async () => {
    mountPage()
    const request = await chooseRestore()
    expect(request.subject).toEqual({ kind: 'post', uri: postUri })
    mounted.push(
      client.mount(AdminActionModal, {
        target,
        intro: false,
        props: { open: true, ...request },
      }),
    )
    client.flushSync()
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
    expect(dialog).not.toBeNull()
    if (!dialog) return
    const spam = [
      ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ].find((radio) =>
      [...(radio.labels ?? [])].some(
        (label) =>
          label.textContent?.trim() ===
          english.moderation.adminAction.reasons.spam,
      ),
    )
    expect(english.moderation.adminAction.reasons.spam).toEqual(
      expect.any(String),
    )
    expect(spam).toBeDefined()
    spam?.click()
    client.flushSync()
    const confirmLabel = english.moderation.adminAction.restore.confirm
    expect(confirmLabel).toEqual(expect.any(String))
    namedButton(dialog, confirmLabel).click()
    await vi.waitFor(() => expect(apiMocks.restoreContent).toHaveBeenCalled())
    expect(apiMocks.getSubjectState).toHaveBeenCalledWith({ subject: postUri })
    expect(apiMocks.restoreContent).toHaveBeenCalledWith(
      expect.objectContaining({ actionId: 'post-action-1' }),
    )
  })

  it.each([
    {
      case: 'B5a: server tombstone Applied',
      source: 'server' as const,
      code: 'Applied' as const,
      outcome: 'applied' as const,
      toastKey: 'applied' as const,
    },
    {
      case: 'B5b: hidden live post Applied',
      source: 'hidden-live' as const,
      code: 'Applied' as const,
      outcome: 'applied' as const,
      toastKey: 'applied' as const,
    },
    {
      case: 'B5c: server tombstone Unchanged',
      source: 'server' as const,
      code: 'Unchanged' as const,
      outcome: 'unchanged' as const,
      toastKey: 'unchanged' as const,
    },
  ])(
    'B5: $case shows the live thread and its reloaded comments',
    async ({ source, code, outcome, toastKey }) => {
      mountPage(source)
      apiMocks.getPost.mockResolvedValue(livePost)
      const request = await chooseRestore()
      const item = await request.refresh(request.subject)
      request.onSettled({
        code,
        item,
        result: { outcome, state: clearedState },
      })
      await vi.waitFor(() => {
        client.flushSync()
        expect(target.textContent).toContain('Restored title')
        expect(target.querySelector('#comments')?.textContent).toContain(
          'Existing reply',
        )
      })
      expect(target.textContent).not.toContain(
        english.post.unavailable.moderated,
      )
      expect(apiMocks.getComments).toHaveBeenCalledWith(
        expect.objectContaining({ post: postUri }),
      )
      expect(toast).toHaveBeenCalledWith({
        type: 'success',
        content: copy(toastKey),
      })
      if (code === 'Unchanged')
        expect(toast).not.toHaveBeenCalledWith(
          expect.objectContaining({ content: copy('applied') }),
        )
    },
  )

  it('B7: an Applied page restore clears cached feeds', async () => {
    mountPage()
    const request = await chooseRestore()
    feeds.set('/', new Feed<unknown, unknown>(async () => undefined))
    expect(feeds.size).toBeGreaterThan(0)
    request.onSettled({
      code: 'Applied',
      item: { kind: 'live', post: livePost },
      result: { outcome: 'applied', state: clearedState },
    })
    client.flushSync()
    expect(feeds.size).toBe(0)
  })

  it.each([
    {
      case: 'a: notFound reread',
      item: { kind: 'unavailable' as const, reason: 'notFound' as const },
      state: clearedState,
    },
    { case: 'b: no reread item', item: undefined, state: removedState },
  ])(
    'B9: $case keeps the appropriate unavailable card',
    async ({ item, state }) => {
      mountPage()
      const request = await chooseRestore()
      request.onSettled({
        code: 'RestoredStillUnavailable',
        ...(item ? { item } : {}),
        result: { outcome: 'applied', state },
      })
      client.flushSync()
      if (item) {
        expect(target.textContent).toContain(english.post.unavailable.notFound)
        expect(
          target.querySelector(
            `button[title="${english.post.actions.more.label}"]`,
          ),
        ).toBeNull()
      } else {
        expect(target.textContent).toContain(english.post.unavailable.moderated)
        expect(target.textContent).toContain(communityText())
      }
      expect(target.textContent).not.toContain('Restored title')
      expect(target.querySelector('#comments')).toBeNull()
      expect(toast).toHaveBeenCalledWith({
        type: 'warning',
        content: copy('stillUnavailable'),
      })
    },
  )

  it('B10a: a failed re-read replaces the moderated tombstone with a reload prompt', async () => {
    mountPage()
    const request = await chooseRestore()
    request.onSettled({
      code: 'AppliedRefreshFailed',
      state: clearedState,
      result: { outcome: 'applied', state: clearedState },
    })
    client.flushSync()
    const reload = english.moderation.adminAction.restore.reloadToSee
    expect(reload).toEqual(expect.any(String))
    expect(target.textContent).not.toContain(english.post.unavailable.moderated)
    expect(target.textContent).toContain(reload)
    expect(target.textContent).toContain(communityText())
    expect(
      target.querySelector(
        `button[title="${english.post.actions.more.label}"]`,
      ),
    ).toBeNull()
    expect(target.querySelector('#comments')).toBeNull()
    expect(toast).toHaveBeenCalledWith({
      type: 'warning',
      content: copy('refreshFailed'),
    })
    const title = english.post.unavailable.unavailableTitle
    expect(title).toEqual(expect.any(String))
    expect(target.textContent).toContain(title)
    expect(document.title).toBe(title)
  })

  it.each([
    {
      case: 'live',
      item: { kind: 'live' as const, post: livePost },
      expected: 'Restored title',
    },
    {
      case: 'notFound',
      item: { kind: 'unavailable' as const, reason: 'notFound' as const },
      expected: english.post.unavailable.notFound,
    },
  ])(
    'B11a: $case onRefreshed updates the page while the modal remains open',
    async ({ item, expected }) => {
      mountPage()
      const request = await chooseRestore()
      request.onRefreshed(item)
      await vi.waitFor(() => {
        client.flushSync()
        expect(target.textContent).toContain(expected)
        if (item.kind === 'live')
          expect(target.querySelector('#comments')?.textContent).toContain(
            'Existing reply',
          )
      })
      expect(modals.adminAction.open).toBe(true)
      expect(modals.adminAction.request).toBe(request)
      expect(
        request.subjectOf({
          kind: 'unavailable',
          reason: 'moderated',
          moderation: ['restore'],
        }),
      ).toEqual({ kind: 'post', uri: postUri })
    },
  )

  it('B5d: a restored legacy-collection post reloads comments from its own URI', async () => {
    mountPage('server', { postUri: legacyUri, commentsPost: postUri })
    apiMocks.getComments
      .mockRejectedValueOnce(new Error('comments failed'))
      .mockResolvedValue(comments)
    const request = await chooseRestore()
    expect(request.subject).toEqual({ kind: 'post', uri: legacyUri })
    request.onSettled({
      code: 'Applied',
      item: { kind: 'live', post: { ...livePost, uri: legacyUri } },
      result: { outcome: 'applied', state: clearedState },
    })
    const retryLabel = english.message.retry
    expect(retryLabel).toEqual(expect.any(String))
    await vi.waitFor(() => {
      client.flushSync()
      expect(target.querySelector('#comments')?.textContent).toContain(
        'Failed to load comments.',
      )
    })
    const section = target.querySelector('#comments')
    if (!section) throw new Error('Missing comments section')
    namedButton(section, retryLabel).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(target.querySelector('#comments')?.textContent).toContain(
        'Existing reply',
      )
    })
    expect(apiMocks.getComments).toHaveBeenCalledTimes(2)
    expect(apiMocks.getComments).toHaveBeenLastCalledWith(
      expect.objectContaining({ post: legacyUri }),
    )
  })

  it('B5e: a thread-root 404 right after a restore shows the unavailable-thread copy', async () => {
    mountPage()
    apiMocks.getComments.mockRejectedValueOnce(
      new XrpcError(404, 'RootNotFound', 'root not found'),
    )
    const request = await chooseRestore()
    request.onSettled({
      code: 'Applied',
      item: { kind: 'live', post: livePost },
      result: { outcome: 'applied', state: clearedState },
    })
    const gone = english.post.unavailable.comments
    expect(gone).toEqual(expect.any(String))
    await vi.waitFor(() => {
      client.flushSync()
      expect(target.querySelector('#comments')?.textContent).toContain(gone)
    })
    expect(target.textContent).toContain('Restored title')
    expect(target.textContent).not.toContain('Failed to load comments.')
  })

  it('B12: a restore that settles after navigating to another post leaves that post on screen', async () => {
    const page = mountPage()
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
        comments: Promise.resolve({ comments: [] }),
        params: {
          postUri: otherUri,
          comments: { post: otherUri, sort: 'hot', depth: 3, limit: 50 },
          thread: {},
        },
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
    expect(target.textContent).not.toContain('Restored title')
    expect(apiMocks.getComments).not.toHaveBeenCalled()
    request.onRefreshed({ kind: 'unavailable', reason: 'notFound' })
    client.flushSync()
    expect(unavailablePosts.has(postUri)).toBe(false)
    expect(target.textContent).toContain('Other post title')
    expect(warn).toHaveBeenCalledTimes(2)
    expect(String(warn.mock.calls[0]?.[0])).not.toContain(postUri)
  })
})
