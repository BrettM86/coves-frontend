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
const instanceSource: ModerationSourceView = {
  authorityDid: 'did:plc:instance' as DID,
  scope: { kind: 'instance' },
}
const communitySource: ModerationSourceView = {
  authorityDid: 'did:plc:community' as DID,
  scope: { kind: 'community', communityDid: 'did:plc:community' as DID },
}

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
  liveComment(middleUri, 'bafymiddle-restored' as CID, 'Middle restored text', {
    viewer: { moderation: ['remove'] },
  })

const liveState: ModerationSubjectState = {
  subject: middleUri,
  version: 'restored-version-2',
  recordState: 'present',
  moderation: { state: 'clear', sources: [] },
}
const unavailableState: ModerationSubjectState = {
  subject: middleUri,
  version: 'restored-version-3',
  recordState: 'present',
  moderation: { state: 'removed', sources: [communitySource] },
}

const restoreTranslations = (
  en.moderation.adminAction as typeof en.moderation.adminAction & {
    restore?: {
      menu?: string
      reloadToSee?: string
      comment?: {
        applied?: string
        unchanged?: string
        stillUnavailable?: string
        refreshFailed?: string
      }
    }
  }
).restore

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
        removedByAdmin(),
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

function menuLabels(): string[] {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button[role="menuitem"]',
    ),
  ].map((button) => button.textContent?.trim() ?? '')
}

async function chooseRestore() {
  await openMiddleMenu()
  const restore = [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button[role="menuitem"]',
    ),
  ].find((button) => button.textContent?.trim() === 'Restore')
  expect(restore, 'middle placeholder has a Restore menu item').toBeDefined()
  expect(restoreTranslations?.menu).toEqual(expect.any(String))
  restore?.click()
  client.flushSync()
  const request = modals.adminAction.request
  expect(request).toBeDefined()
  if (!request) throw new Error('Missing admin action request')
  if (request.mode !== 'restore') throw new Error('Expected restore request')
  return request
}

async function expectMiddleMenuWithoutActions() {
  await openMiddleMenu()
  expect(restoreTranslations?.menu).toEqual(expect.any(String))
  expect(menuLabels()).not.toContain(restoreTranslations?.menu)
  expect(menuLabels()).not.toContain(en.moderation.adminAction.remove.menu)
}

describe('restoring the middle comment in place', () => {
  it('B3: Applied renders the live comment with author and controls, replaces only its slot, and succeeds', async () => {
    const request = await chooseRestore()
    request.onSettled({
      code: 'Applied',
      item: middleLive(),
      result: { outcome: 'applied', state: liveState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('Middle restored text')
    expect(middleSlot().textContent).toContain('author.test')
    expect(buttonsLabelled(middleSlot(), 'Upvote')).toHaveLength(1)
    expect(buttonsLabelled(middleSlot(), 'Downvote')).toHaveLength(1)
    expect(buttonsLabelled(middleSlot(), en.comment.reply)).toHaveLength(1)
    await openMiddleMenu()
    expect(menuLabels()).toContain(en.moderation.adminAction.remove.menu)
    expect(restoreTranslations?.menu).toEqual(expect.any(String))
    expect(menuLabels()).not.toContain(restoreTranslations?.menu)
    expect(restoreTranslations?.comment?.applied).toEqual(expect.any(String))
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      content: restoreTranslations?.comment?.applied,
    })
    const [first, , last] = target.querySelectorAll(
      '[data-testid="comment-slot"]',
    )
    expect(first?.textContent).toContain('First sibling remains live')
    expect(last?.textContent).toContain('Last sibling remains live')
    if (!first || !last) throw new Error('Missing sibling comment slots')
    expect(buttonsLabelled(first, en.comment.reply)).toHaveLength(1)
    expect(buttonsLabelled(last, en.comment.reply)).toHaveLength(1)
    expect(harness.currentComments()[1].viewer?.moderation).toEqual(['remove'])
  })

  it('B4: Unchanged renders the re-read live text and reports unchanged instead of applied', async () => {
    const request = await chooseRestore()
    request.onSettled({
      code: 'Unchanged',
      item: middleLive(),
      result: { outcome: 'unchanged', state: liveState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('Middle restored text')
    expect(restoreTranslations?.comment?.unchanged).toEqual(expect.any(String))
    expect(restoreTranslations?.comment?.applied).toEqual(expect.any(String))
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      content: restoreTranslations?.comment?.unchanged,
    })
    expect(toast).not.toHaveBeenCalledWith(
      expect.objectContaining({
        content: restoreTranslations?.comment?.applied,
      }),
    )
  })

  it.each([
    {
      case: 'with a re-read community-moderator placeholder',
      item: tombstone({
        ...removedByAdmin(),
        moderation: { state: 'removed', sources: [communitySource] },
        viewer: { moderation: [] },
      }),
      placeholder: en.comment.placeholder.removedByModerator,
    },
    {
      case: 'without a re-read item',
      item: undefined,
      placeholder: en.comment.placeholder.removedByModerator,
    },
  ])(
    'B5: RestoredStillUnavailable $case keeps a safe placeholder and warns',
    async ({ item, placeholder }) => {
      const request = await chooseRestore()
      request.onSettled({
        code: 'RestoredStillUnavailable',
        result: { outcome: 'applied', state: unavailableState },
        ...(item ? { item } : {}),
      })
      client.flushSync()

      expect(middleSlot().textContent).toContain(placeholder)
      expect(middleSlot().textContent).not.toContain(
        en.comment.placeholder.removedByAdmin,
      )
      expect(buttonsLabelled(middleSlot(), 'Upvote')).toEqual([])
      expect(buttonsLabelled(middleSlot(), 'Downvote')).toEqual([])
      expect(buttonsLabelled(middleSlot(), en.comment.reply)).toEqual([])
      await expectMiddleMenuWithoutActions()
      expect(harness.currentComments()[1].viewer?.moderation ?? []).toEqual([])
      expect(restoreTranslations?.comment?.stillUnavailable).toEqual(
        expect.any(String),
      )
      expect(toast).toHaveBeenCalledWith({
        type: 'warning',
        content: restoreTranslations?.comment?.stillUnavailable,
      })
    },
  )

  it('B5: RestoredStillUnavailable without a re-read item and an author-deleted record shows the author-deleted placeholder', async () => {
    const request = await chooseRestore()
    request.onSettled({
      code: 'RestoredStillUnavailable',
      result: {
        outcome: 'applied',
        state: {
          ...unavailableState,
          recordState: 'deleted',
          moderation: { state: 'clear', sources: [] },
        },
      },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain(
      en.comment.placeholder.deletedByUser,
    )
    expect(middleSlot().textContent).not.toContain(
      en.comment.placeholder.removedByAdmin,
    )
    expect(middleSlot().textContent).not.toContain(
      en.comment.placeholder.removedByModerator,
    )
    expect(
      middleSlot().querySelector(`[aria-label="${en.post.badges.deleted}"]`),
    ).not.toBeNull()
    expect(
      middleSlot().querySelector(`[aria-label="${en.post.badges.removed}"]`),
    ).toBeNull()
    expect(middleSlot().textContent).not.toContain('handle.invalid')
    expect(middleSlot().textContent).not.toContain('removedauthor')
    expect(middleSlot().querySelector('a[href*="/profile/"]')).toBeNull()
    await expectMiddleMenuWithoutActions()
    expect(harness.currentComments()[1].viewer?.moderation ?? []).toEqual([])
  })

  it('B6: AppliedRefreshFailed shows a neutral reload line without stale badges or controls and warns', async () => {
    const request = await chooseRestore()
    request.onSettled({
      code: 'AppliedRefreshFailed',
      state: liveState,
      result: { outcome: 'applied', state: liveState },
    })
    client.flushSync()

    expect(middleSlot().textContent).not.toContain(
      en.comment.placeholder.removedByAdmin,
    )
    expect(restoreTranslations?.reloadToSee).toEqual(expect.any(String))
    expect(middleSlot().textContent).toContain(restoreTranslations?.reloadToSee)
    expect(
      middleSlot().querySelector(`[aria-label="${en.post.badges.removed}"]`),
    ).toBeNull()
    expect(
      middleSlot().querySelector(`[aria-label="${en.post.badges.deleted}"]`),
    ).toBeNull()
    expect(buttonsLabelled(middleSlot(), 'Upvote')).toEqual([])
    expect(buttonsLabelled(middleSlot(), 'Downvote')).toEqual([])
    expect(buttonsLabelled(middleSlot(), en.comment.reply)).toEqual([])
    // Until a re-read, the row names no author: not the tombstone's real DID,
    // not handle.invalid, and not the deleted-author placeholder.
    expect(middleSlot().textContent).not.toContain(en.comment.deletedAuthor)
    expect(middleSlot().textContent).not.toContain('handle.invalid')
    expect(middleSlot().textContent).not.toContain('removedauthor')
    expect(middleSlot().querySelector('a[href*="/profile/"]')).toBeNull()
    expect(harness.currentComments()[1].author).toBeUndefined()
    await expectMiddleMenuWithoutActions()
    expect(harness.currentComments()[1].viewer?.moderation ?? []).toEqual([])
    expect(restoreTranslations?.comment?.refreshFailed).toEqual(
      expect.any(String),
    )
    expect(toast).toHaveBeenCalledWith({
      type: 'warning',
      content: restoreTranslations?.comment?.refreshFailed,
    })
  })

  it('B7: onRefreshed replaces the comment in place while keeping the restore modal open', async () => {
    const request = await chooseRestore()
    request.onRefreshed(middleLive())
    client.flushSync()

    expect(middleSlot().textContent).toContain('Middle restored text')
    await openMiddleMenu()
    expect(menuLabels()).toContain(en.moderation.adminAction.remove.menu)
    expect(modals.adminAction.open).toBe(true)
    expect(modals.adminAction.request).toBe(request)
  })
})
