// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import type {
  AtUri,
  CID,
  CommentView,
  ModerationSourceView,
  ModerationSubjectState,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import en from '$lib/app/state/i18n/en.json'
import { modals } from '$lib/feature/moderation/moderation.svelte'
import type { NormalizedCommentView } from './comments.svelte'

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
    route: { id: '/c/[handle=handle]/post/[owner=actor]/[rkey]' },
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}))
// A signed-in reader, not the comment author.
const profile = vi.hoisted(() => ({
  isAuthenticated: true,
  meta: {},
  current: {
    type: 'authenticated',
    did: 'did:plc:reader',
    handle: 'reader.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
vi.mock('$lib/api/client.svelte', () => ({ coves: () => ({}) }))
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
  slide: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

const authorDid = 'did:plc:removedauthor' as DID
const postRef = {
  uri: 'at://did:plc:author/social.coves.community.post/one' as AtUri,
  cid: 'bafypost' as CID,
}
const middleUri =
  'at://did:plc:removedauthor/social.coves.community.comment/middle' as AtUri
const oldLink = 'https://old.example.test/live'
const instanceSource: ModerationSourceView = {
  authorityDid: 'did:plc:instance' as DID,
  scope: { kind: 'instance' },
}

// The same wire tombstone and instance-scope removal as Comment.moderation.browser.test.ts.
function tombstone(overrides: Partial<CommentView>): CommentView {
  return {
    uri: `at://${authorDid}/social.coves.community.comment/gone` as AtUri,
    cid: 'bafygone' as CID,
    createdAt: '2026-09-01T00:00:00Z',
    indexedAt: '2026-09-01T00:00:00Z',
    author: { did: authorDid, handle: 'handle.invalid' as Handle },
    post: postRef,
    parent: postRef,
    record: null,
    isDeleted: true,
    deletedAt: '2026-09-02T00:00:00Z',
    stats: { upvotes: 3, downvotes: 0, score: 3, replyCount: 0 },
    ...overrides,
  }
}

const removedByAdmin = (): CommentView =>
  tombstone({
    uri: middleUri,
    cid: 'bafymiddle-removed' as CID,
    deletionReason: 'moderator',
    moderation: { state: 'removed', sources: [instanceSource] },
    viewer: { moderation: ['restore'] },
  })

function liveComment(
  uri: AtUri,
  cid: CID,
  content: string,
  overrides: Partial<CommentView> = {},
): CommentView {
  return tombstone({
    uri,
    cid,
    author: { did: authorDid, handle: 'author.test' as Handle },
    record: {
      $type: 'social.coves.community.comment',
      content,
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-09-01T00:00:00Z',
    },
    isDeleted: false,
    deletedAt: undefined,
    ...overrides,
  })
}

const middleLive = () =>
  liveComment(middleUri, 'bafymiddle-live' as CID, 'Middle live comment', {
    viewer: { moderation: ['remove'] },
  })

const removedState: ModerationSubjectState = {
  subject: middleUri,
  version: 'removed-version-2',
  recordState: 'present',
  moderation: { state: 'removed', sources: [instanceSource] },
}

// These paths are intentionally read from en.json: missing keys must fail after
// the missing Remove entry has been implemented, rather than passing as raw keys.
const removeTranslations = (
  en.moderation.adminAction as typeof en.moderation.adminAction & {
    remove?: {
      menu?: string
      comment?: { applied?: string; unchanged?: string; refreshFailed?: string }
    }
  }
).remove

let target: HTMLDivElement
let client: typeof import('svelte')
let Harness: typeof import('./CommentList.test-harness.svelte').default
let harness: ReturnType<(typeof import('svelte'))['mount']> & {
  currentComments(): NormalizedCommentView[]
}

beforeAll(async () => {
  Harness = (await import('./CommentList.test-harness.svelte')).default
}, 30_000)

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  toast.mockReset()
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
  harness = client.mount(Harness, {
    target,
    intro: false,
    props: {
      initialComments: [
        liveComment(
          'at://did:plc:removedauthor/social.coves.community.comment/first' as AtUri,
          'bafyfirst' as CID,
          'First sibling remains live',
        ),
        middleLive(),
        liveComment(
          'at://did:plc:removedauthor/social.coves.community.comment/last' as AtUri,
          'bafylast' as CID,
          'Last sibling remains live',
        ),
      ],
      postRef,
    },
  })
  client.flushSync()
})

afterEach(async () => {
  await client.unmount(harness, { outro: false })
  modals.adminAction = { open: false, request: undefined }
  target.remove()
  vi.unstubAllGlobals()
})

function middleSlot(): HTMLDivElement {
  const slot = [
    ...target.querySelectorAll<HTMLDivElement>('[data-testid="comment-slot"]'),
  ].find((element) => element.dataset.uri === middleUri)
  if (!slot) throw new Error('Missing middle comment slot')
  return slot
}

function buttonsLabelled(scope: ParentNode, name: string): HTMLButtonElement[] {
  return [...scope.querySelectorAll<HTMLButtonElement>('button')].filter(
    (button) =>
      button.getAttribute('aria-label') === name ||
      button.textContent?.trim() === name ||
      // The upvote button is named by visually hidden text plus its score.
      button.querySelector('.sr-only')?.textContent?.trim() === name,
  )
}

async function openMiddleMenu() {
  const trigger = middleSlot().querySelector<HTMLButtonElement>(
    `button[title="${en.comment.actions.label}"]`,
  )
  expect(trigger).not.toBeNull()
  trigger?.click()
  await vi.waitFor(() => {
    client.flushSync()
    expect(document.body.querySelector('.portal-mount button')).not.toBeNull()
  })
}

function removeMenuItem(): HTMLButtonElement | undefined {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button',
    ),
  ].find(
    (button) =>
      button.textContent?.trim() === (removeTranslations?.menu ?? 'Remove'),
  )
}

async function chooseRemove() {
  await openMiddleMenu()
  const remove = removeMenuItem()
  expect(remove, 'middle comment has a Remove menu item').toBeDefined()
  expect(removeTranslations?.menu).toEqual(expect.any(String))
  remove?.click()
  client.flushSync()
  const request = modals.adminAction.request
  expect(request).toBeDefined()
  if (!request) throw new Error('Missing admin action request')
  return request
}

describe('removing the middle comment in place', () => {
  it('B6: Applied renders the re-read placeholder, updates only its slot and shows success', async () => {
    const request = await chooseRemove()
    request.onSettled({
      code: 'Applied',
      item: removedByAdmin(),
      result: { outcome: 'applied', state: removedState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('[Removed by server admin]')
    expect(buttonsLabelled(middleSlot(), 'Upvote')).toEqual([])
    expect(buttonsLabelled(middleSlot(), 'Downvote')).toEqual([])
    expect(buttonsLabelled(middleSlot(), en.comment.reply)).toEqual([])
    await openMiddleMenu()
    expect(removeMenuItem()).toBeUndefined()
    expect(removeTranslations?.comment?.applied).toEqual(expect.any(String))
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      content: removeTranslations?.comment?.applied,
    })
    const [first, , last] = target.querySelectorAll(
      '[data-testid="comment-slot"]',
    )
    expect(first?.textContent).toContain('First sibling remains live')
    expect(last?.textContent).toContain('Last sibling remains live')
    if (!first || !last) throw new Error('Missing sibling comment slots')
    expect(buttonsLabelled(first, en.comment.reply)).toHaveLength(1)
    expect(buttonsLabelled(last, en.comment.reply)).toHaveLength(1)
    expect(harness.currentComments()[1].viewer?.moderation).toEqual(['restore'])
  })

  it('B7: Unchanged shows the already-removed toast, not the applied toast', async () => {
    const request = await chooseRemove()
    request.onSettled({
      code: 'Unchanged',
      item: removedByAdmin(),
      result: { outcome: 'unchanged', state: removedState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('[Removed by server admin]')
    expect(removeTranslations?.comment?.unchanged).toEqual(expect.any(String))
    expect(removeTranslations?.comment?.applied).toEqual(expect.any(String))
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        content: removeTranslations?.comment?.unchanged,
      }),
    )
    expect(toast).not.toHaveBeenCalledWith(
      expect.objectContaining({
        content: removeTranslations?.comment?.applied,
      }),
    )
  })

  it('B8: AppliedRefreshFailed strips stale facets, moderation tokens and vote/reply controls, and warns', async () => {
    const middle = harness.currentComments()[1]
    middle.record.facets = [
      {
        index: { byteStart: 0, byteEnd: 11 },
        features: [{ $type: 'social.coves.richtext.facet#link', uri: oldLink }],
      },
    ]
    middle.record.content = 'Old link now'
    client.flushSync()
    expect(middleSlot().querySelector(`a[href="${oldLink}"]`)).not.toBeNull()

    const request = await chooseRemove()
    request.onSettled({
      code: 'AppliedRefreshFailed',
      state: removedState,
      result: { outcome: 'applied', state: removedState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('[Removed by server admin]')
    expect(middleSlot().textContent).not.toContain('*')
    expect(middleSlot().querySelector(`a[href="${oldLink}"]`)).toBeNull()
    expect(buttonsLabelled(middleSlot(), 'Upvote')).toEqual([])
    expect(buttonsLabelled(middleSlot(), 'Downvote')).toEqual([])
    expect(buttonsLabelled(middleSlot(), en.comment.reply)).toEqual([])
    await openMiddleMenu()
    expect(removeMenuItem()).toBeUndefined()
    expect(harness.currentComments()[1].viewer?.moderation ?? []).toEqual([])
    expect(removeTranslations?.comment?.refreshFailed).toEqual(
      expect.any(String),
    )
    expect(toast).toHaveBeenCalledWith({
      type: 'warning',
      content: removeTranslations?.comment?.refreshFailed,
    })
  })

  it('B9: ContentChanged replaces the middle comment without closing the modal', async () => {
    const request = await chooseRemove()
    request.onRefreshed(
      liveComment(
        middleUri,
        'bafymiddle-edited' as CID,
        'Middle edited on server',
        {
          viewer: { moderation: ['remove'] },
        },
      ),
    )
    client.flushSync()

    expect(middleSlot().textContent).toContain('Middle edited on server')
    expect(middleSlot().textContent).not.toContain('Middle live comment')
    expect(harness.currentComments()[1].cid).toBe('bafymiddle-edited')
    expect(modals.adminAction.open).toBe(true)
    expect(modals.adminAction.request).toBe(request)
  })
})
