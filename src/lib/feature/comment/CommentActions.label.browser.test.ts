// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  CommentView,
  ModerationContentLabel,
  PostView,
} from '$lib/api/coves/types'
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
const commentCid = 'bafycommenttarget' as CID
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
const nsfwLabels: ModerationContentLabel[] = [
  {
    value: 'nsfw',
    sources: [
      {
        authorityDid: 'did:web:coves.test' as DID,
        scope: { kind: 'instance' },
      },
    ],
  },
]

function comment(
  viewer?: CommentView['viewer'],
  moderation?: CommentView['moderation'],
): CommentView {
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
      content: 'A comment to label',
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-10-02T00:00:00Z',
    },
    ...(viewer ? { viewer } : {}),
    ...(moderation ? { moderation } : {}),
  }
}

const noLabels: ModerationContentLabel[] = []

const markNsfw = english.moderation.adminAction.label.menu
const retractNsfw = english.moderation.adminAction.retract.menu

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

async function openMenu(
  initialComment: CommentView,
): Promise<() => CommentView> {
  const Harness = (await import('./CommentActions.test-harness.svelte')).default
  const component = client.mount(Harness, {
    target,
    props: { initialComment },
    intro: false,
  })
  mounted = component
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
  const currentComment = (component as { currentComment?: () => CommentView })
    .currentComment
  if (!currentComment) throw new Error('Harness missing currentComment')
  return currentComment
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

function clickMenuItem(label: string): void {
  const button = menuButtons().find(
    (candidate) => candidate.textContent?.trim() === label,
  )
  expect(button, `menu item ${label}`).toBeDefined()
  button?.click()
  client.flushSync()
}

describe('comment action menu NSFW label tools', () => {
  it.each([
    { tokens: ['label'], shown: [markNsfw], hidden: [retractNsfw] },
    { tokens: ['retract-label'], shown: [retractNsfw], hidden: [markNsfw] },
    {
      tokens: ['label', 'retract-label'],
      shown: [markNsfw, retractNsfw],
      hidden: [],
    },
    { tokens: ['remove'], shown: [], hidden: [markNsfw, retractNsfw] },
    { tokens: [], shown: [], hidden: [markNsfw, retractNsfw] },
  ])(
    'viewer.moderation $tokens offers $shown',
    async ({ tokens, shown, hidden }) => {
      await openMenu(comment({ moderation: tokens }))

      for (const label of shown) expect(menuLabels()).toContain(label)
      for (const label of hidden) expect(menuLabels()).not.toContain(label)
    },
  )

  it('omitted viewer offers neither label tool', async () => {
    await openMenu(comment())

    expect(menuLabels()).not.toContain(markNsfw)
    expect(menuLabels()).not.toContain(retractNsfw)
  })

  it.each([
    {
      mode: 'label',
      menu: markNsfw,
      token: 'label',
      before: undefined,
      after: { state: 'clear', contentLabels: nsfwLabels },
      expected: nsfwLabels,
    },
    {
      mode: 'retract',
      menu: retractNsfw,
      token: 'retract-label',
      before: { state: 'clear', contentLabels: nsfwLabels },
      after: { state: 'clear', contentLabels: noLabels },
      expected: [],
    },
  ] as const)(
    '$menu opens the $mode request for the comment and writes the refreshed moderation back',
    async ({ mode, menu, token, before, after, expected }) => {
      const currentComment = await openMenu(
        comment({ moderation: [token] }, before),
      )
      apiMocks.getComments.mockResolvedValue({
        post,
        comments: [{ comment: comment({ moderation: [token] }, after) }],
      })
      clickMenuItem(menu)

      const { modals } =
        await import('$lib/feature/moderation/moderation.svelte')
      expect(modals.adminAction.open).toBe(true)
      const request = modals.adminAction.request
      expect(request?.mode).toBe(mode)
      expect(request?.subject).toEqual({
        kind: 'comment',
        uri: commentUri,
        cid: commentCid,
      })
      if (!request) return

      const item = await request.refresh({ kind: 'comment', uri: commentUri })
      expect(apiMocks.getComments).toHaveBeenCalledWith(
        expect.objectContaining({ post: postUri }),
      )
      request.onSettled({ code: 'Applied', item, result: {} } as never)
      client.flushSync()

      expect(currentComment().moderation?.contentLabels ?? []).toEqual(expected)
    },
  )

  it.each([
    {
      mode: 'label',
      menu: markNsfw,
      token: 'label',
      before: undefined,
      after: { state: 'clear', contentLabels: nsfwLabels },
      expected: nsfwLabels,
    },
    {
      mode: 'retract',
      menu: retractNsfw,
      token: 'retract-label',
      before: { state: 'clear', contentLabels: nsfwLabels },
      after: { state: 'clear', contentLabels: noLabels },
      expected: [],
    },
  ] as const)(
    'a $mode that applied but could not refresh writes the returned moderation state back',
    async ({ menu, token, before, after, expected }) => {
      const currentComment = await openMenu(
        comment({ moderation: [token] }, before),
      )
      clickMenuItem(menu)
      const { modals } =
        await import('$lib/feature/moderation/moderation.svelte')
      const request = modals.adminAction.request
      if (!request) throw new Error('Missing admin action request')

      request.onSettled({
        code: 'AppliedRefreshFailed',
        state: {
          subject: commentUri,
          version: 'v2',
          recordState: 'present',
          currentSubject: { uri: commentUri, cid: commentCid },
          moderation: after,
        },
        result: {},
      } as never)
      client.flushSync()

      expect(currentComment().moderation?.contentLabels ?? []).toEqual(expected)
    },
  )
})

describe('comment label request on a reread tombstone', () => {
  const deleted: CommentView = { ...comment(), isDeleted: true }
  const recordless = {
    ...comment(),
    record: undefined,
  } as unknown as CommentView

  it.each([
    { title: 'a deleted comment', item: deleted },
    { title: 'a comment with no record', item: recordless },
  ])('Mark NSFW offers no strong subject for $title', async ({ item }) => {
    await openMenu(comment({ moderation: ['label'] }))
    clickMenuItem(markNsfw)
    const { modals } = await import('$lib/feature/moderation/moderation.svelte')
    const request = modals.adminAction.request
    if (!request) throw new Error('Missing admin action request')

    expect(request.subjectOf(item)).toBeUndefined()
  })
})
