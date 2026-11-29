// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type { AtUri, CID, CommentView, PostView } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import english from '$lib/app/state/i18n/en.json'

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
const commentCid = 'bafycommenttarget' as CID
const secondCommentCid = 'bafycommentsecond' as CID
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

function comment(viewer?: CommentView['viewer']): CommentView {
  return {
    uri: commentUri,
    cid: commentCid,
    author: {
      did: 'did:plc:commentauthor' as DID,
      handle: 'commentauthor.test' as Handle,
    },
    createdAt: '2026-10-02T00:00:00Z',
    indexedAt: '2026-10-02T00:00:00Z',
    post: postRef,
    parent: postRef,
    stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
    record: {
      $type: 'social.coves.community.comment',
      content: 'A comment to moderate',
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-10-02T00:00:00Z',
    },
    ...(viewer ? { viewer } : {}),
  }
}

// A nested reply: its parent is another comment, distinct from the root post.
function nestedReply(viewer?: CommentView['viewer']): CommentView {
  const parentRef = { uri: parentCommentUri, cid: 'bafycommentparent' as CID }
  return {
    ...comment(viewer),
    parent: parentRef,
    record: {
      $type: 'social.coves.community.comment',
      content: 'A comment to moderate',
      reply: { root: postRef, parent: parentRef },
      createdAt: '2026-10-02T00:00:00Z',
    },
  }
}

const removeLabel = (
  english.moderation.adminAction as { remove?: { menu?: string } }
).remove?.menu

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
    comments: [{ comment: comment({ moderation: ['remove'] }) }],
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
    'button[title="Actions"]',
  )
  if (!trigger) throw new Error('Missing comment actions menu trigger')
  trigger.click()
  await vi.waitFor(
    () => expect(menuLabels()).toContain(english.moderation.report),
    { timeout: 5_000, interval: 5 },
  )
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

describe('comment action menu removal', () => {
  it('B1: exposes the translated Remove entry for an authorized comment', async () => {
    await openMenu(comment({ moderation: ['remove'] }))

    expect(menuLabels()).toContain(removeLabel)
  })

  it.each([
    { case: 'omitted viewer.moderation', viewer: undefined },
    { case: 'empty viewer.moderation', viewer: { moderation: [] } },
    { case: 'unknown token', viewer: { moderation: ['future-token'] } },
  ])('B2: no Remove entry for $case; Report remains', async ({ viewer }) => {
    await openMenu(comment(viewer))

    expect(menuLabels()).not.toContain('Remove')
    expect(menuLabels()).toContain(english.moderation.report)
  })

  it('B3: opens the remove request with the selected subject, post-scoped refresh, and subjectOf', async () => {
    await openMenu(nestedReply({ moderation: ['remove'] }))
    const removeButton = menuButtons().find(
      (button) => button.textContent?.trim() === 'Remove',
    )
    expect(removeButton).toBeDefined()
    removeButton?.click()
    client.flushSync()

    const { modals } = await import('$lib/feature/moderation/moderation.svelte')
    expect(modals.adminAction.open).toBe(true)
    const request = modals.adminAction.request
    expect(request?.mode).toBe('remove')
    expect(request?.subject).toEqual({
      kind: 'comment',
      uri: commentUri,
      cid: commentCid,
    })
    if (!request) return

    await request.refresh({ kind: 'comment', uri: commentUri })
    expect(apiMocks.getComments).toHaveBeenCalledWith(
      expect.objectContaining({ post: postUri }),
    )
    expect(apiMocks.getComments).not.toHaveBeenCalledWith(
      expect.objectContaining({ post: parentCommentUri }),
    )
    expect(
      request.subjectOf({
        ...comment(),
        uri: secondCommentUri,
        cid: secondCommentCid,
      }),
    ).toEqual({
      kind: 'comment',
      uri: secondCommentUri,
      cid: secondCommentCid,
    })
  })

  it.each([
    {
      code: 'Applied',
      outcome: { code: 'Applied', item: comment(), result: {} },
    },
    {
      code: 'Unchanged',
      outcome: { code: 'Unchanged', item: comment(), result: {} },
    },
    {
      code: 'AppliedRefreshFailed',
      outcome: {
        code: 'AppliedRefreshFailed',
        state: { moderation: { state: 'removed' } },
        result: {},
      },
    },
  ])(
    'B4: a settled $code removal drops cached feeds so the thread reloads',
    async ({ outcome }) => {
      const { feeds } = await import('$lib/feature/feeds/feed.svelte')
      await openMenu(comment({ moderation: ['remove'] }))
      menuButtons()
        .find((button) => button.textContent?.trim() === 'Remove')
        ?.click()
      client.flushSync()
      const { modals } =
        await import('$lib/feature/moderation/moderation.svelte')
      const request = modals.adminAction.request
      if (request?.mode !== 'remove') throw new Error('Missing remove request')
      feeds.set('/c/[handle=handle]/post/[owner=actor]/[rkey]', {} as never)

      request.onSettled(outcome as never)

      expect(feeds.size).toBe(0)
    },
  )
})
