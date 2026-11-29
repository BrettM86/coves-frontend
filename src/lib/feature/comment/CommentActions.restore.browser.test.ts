// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  CommentView,
  ModerationSourceView,
  PostView,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import en from '$lib/app/state/i18n/en.json'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    state: {},
    url: new URL('http://localhost/c/community.test/post/author.test/one'),
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  pushState: vi.fn(),
  replaceState: vi.fn(),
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
  getComments: vi.fn<CovesClient['getComments']>(),
}))
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ getComments: apiMocks.getComments }),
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

const postUri =
  'at://did:plc:postauthor/social.coves.community.post/one' as AtUri
const commentUri =
  'at://did:plc:commentauthor/social.coves.community.comment/target' as AtUri
const secondCommentUri =
  'at://did:plc:commentauthor/social.coves.community.comment/second' as AtUri
const parentCommentUri =
  'at://did:plc:parentauthor/social.coves.community.comment/parent' as AtUri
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
  community: { did: 'did:plc:community' as DID, name: 'community' },
}
const instanceSource: ModerationSourceView = {
  authorityDid: 'did:plc:instance' as DID,
  scope: { kind: 'instance' },
}

function removedComment(viewer?: CommentView['viewer']): CommentView {
  const parentRef = { uri: parentCommentUri, cid: 'bafyparent' as CID }
  return {
    uri: commentUri,
    cid: 'bafystale-removed' as CID,
    author: {
      did: 'did:plc:commentauthor' as DID,
      handle: 'handle.invalid' as Handle,
    },
    createdAt: '2026-10-02T00:00:00Z',
    indexedAt: '2026-10-02T00:00:00Z',
    post: postRef,
    parent: parentRef,
    stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
    record: null,
    isDeleted: true,
    deletionReason: 'moderator',
    moderation: { state: 'removed', sources: [instanceSource] },
    ...(viewer ? { viewer } : {}),
  }
}

function liveComment(): CommentView {
  return {
    ...removedComment(),
    uri: secondCommentUri,
    cid: 'bafysecond-live' as CID,
    isDeleted: false,
    deletionReason: undefined,
    record: {
      $type: 'social.coves.community.comment',
      content: 'Restored text',
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-10-02T00:00:00Z',
    },
  }
}

const restoreLabel = (
  en.moderation.adminAction as typeof en.moderation.adminAction & {
    restore?: { menu?: string }
  }
).restore?.menu

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  apiMocks.getComments.mockReset()
  apiMocks.getComments.mockResolvedValue({
    post,
    comments: [{ comment: liveComment() }],
  })
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
}, 30_000)

afterEach(async () => {
  const component = mounted
  mounted = undefined
  if (component) await client.unmount(component, { outro: false })
  target.remove()
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  modals.adminAction = { open: false, request: undefined }
  vi.unstubAllGlobals()
})

async function openMenu(initialComment: CommentView): Promise<void> {
  const Harness = (await import('./CommentActions.test-harness.svelte')).default
  mounted = client.mount(Harness, {
    target,
    props: { initialComment },
    intro: false,
  })
  client.flushSync()
  const trigger = target.querySelector<HTMLButtonElement>(
    `button[title="${en.comment.actions.label}"]`,
  )
  if (!trigger) throw new Error('Missing comment actions menu trigger')
  trigger.click()
  await vi.waitFor(() => expect(menuLabels()).toContain(en.moderation.report), {
    timeout: 5_000,
    interval: 5,
  })
}

function menuButtons(): HTMLButtonElement[] {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button[role="menuitem"]',
    ),
  ]
}

function menuLabels(): string[] {
  return menuButtons().map((button) => button.textContent?.trim() ?? '')
}

describe('comment action menu restore', () => {
  it('B1: offers Restore instead of Remove on an authorized removed placeholder', async () => {
    await openMenu(removedComment({ moderation: ['restore'] }))

    expect(menuLabels()).toContain('Restore')
    expect(restoreLabel).toEqual(expect.any(String))
    expect(menuLabels()).toContain(restoreLabel)
    expect(menuLabels()).not.toContain(en.moderation.adminAction.remove.menu)
  })

  it('B1: omits Restore without viewer.moderation while keeping Report', async () => {
    await openMenu(removedComment())

    expect(menuLabels()).not.toContain('Restore')
    expect(menuLabels()).toContain(en.moderation.report)
  })

  it('B2: opens a URI-only restore request with root-post refresh and conditional subjectOf', async () => {
    await openMenu(removedComment({ moderation: ['restore'] }))
    const restoreButton = menuButtons().find(
      (button) => button.textContent?.trim() === 'Restore',
    )
    expect(restoreButton).toBeDefined()
    expect(restoreLabel).toEqual(expect.any(String))
    restoreButton?.click()
    client.flushSync()

    const { modals } = await import('$lib/feature/moderation/moderation.svelte')
    expect(modals.adminAction.open).toBe(true)
    const request = modals.adminAction.request
    expect(request?.mode).toBe('restore')
    expect(request?.subject).toEqual({ kind: 'comment', uri: commentUri })
    if (!request) throw new Error('Missing restore request')

    await request.refresh({ kind: 'comment', uri: secondCommentUri })
    expect(apiMocks.getComments).toHaveBeenCalledWith(
      expect.objectContaining({ post: postUri }),
    )
    expect(apiMocks.getComments).not.toHaveBeenCalledWith(
      expect.objectContaining({ post: parentCommentUri }),
    )
    expect(request.subjectOf(liveComment())).toEqual({
      kind: 'comment',
      uri: secondCommentUri,
      cid: 'bafysecond-live',
    })
    expect(
      request.subjectOf({
        ...removedComment(),
        uri: secondCommentUri,
      }),
    ).toEqual({ kind: 'comment', uri: secondCommentUri })
  })

  it.each([
    {
      code: 'Applied',
      outcome: { code: 'Applied', item: liveComment(), result: {} },
    },
    {
      code: 'Unchanged',
      outcome: { code: 'Unchanged', item: liveComment(), result: {} },
    },
    {
      code: 'RestoredStillUnavailable',
      outcome: {
        code: 'RestoredStillUnavailable',
        result: {
          state: { recordState: 'present', moderation: { state: 'removed' } },
        },
      },
    },
    {
      code: 'AppliedRefreshFailed',
      outcome: {
        code: 'AppliedRefreshFailed',
        state: { moderation: { state: 'clear' } },
        result: {},
      },
    },
  ])(
    'B5: a settled $code restore drops cached feeds so the thread reloads',
    async ({ outcome }) => {
      const { feeds } = await import('$lib/feature/feeds/feed.svelte')
      await openMenu(removedComment({ moderation: ['restore'] }))
      menuButtons()
        .find((button) => button.textContent?.trim() === 'Restore')
        ?.click()
      client.flushSync()
      const { modals } =
        await import('$lib/feature/moderation/moderation.svelte')
      const request = modals.adminAction.request
      if (request?.mode !== 'restore')
        throw new Error('Missing restore request')
      feeds.set('/c/[handle=handle]/post/[owner=actor]/[rkey]', {} as never)

      request.onSettled(outcome as never)

      expect(feeds.size).toBe(0)
    },
  )
})
