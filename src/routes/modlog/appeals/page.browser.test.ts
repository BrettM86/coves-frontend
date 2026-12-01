// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import type {
  AppealQueueEntry,
  AtUri,
  CID,
  CommentView,
  ListAppealsOutput,
  PostView,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { DID, Handle } from '$lib/types/atproto'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    url: new URL('http://localhost/modlog/appeals'),
    data: {},
    params: {},
    route: { id: '/modlog/appeals' },
    status: 200,
    state: {},
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  invalidate: vi.fn(async () => {}),
  invalidateAll: vi.fn(async () => {}),
  goto: vi.fn(async () => {}),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
}))
const moderation = vi.hoisted(() => ({ openAdminAction: vi.fn() }))
vi.mock(
  '$lib/feature/moderation/moderation.svelte',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    openAdminAction: moderation.openAdminAction,
  }),
)
const api = vi.hoisted(() => ({
  listAppeals: vi.fn(),
  denyAppeal: vi.fn(),
  getPost: vi.fn(),
  getComments: vi.fn(),
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: {
    current: {
      type: 'authenticated',
      did: 'did:plc:admin',
      handle: 'admin.coves.social',
      jwt: 'authenticated',
    },
    isAuthenticated: true,
    meta: {},
    sessionExpired: false,
  },
}))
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

import { settings } from '$lib/app/state/settings.svelte'
import AppealsPage from './+page.svelte'
import AppealsPageHarness from './AppealsPage.test-harness.svelte'

/** jsdom has no Web Animations; finish Svelte transitions at once so dialogs open and close. */
class InstantAnimation {
  currentTime = 0
  playState = 'finished'
  effect = null
  cancel(): void {}
  set onfinish(callback: (() => void) | null) {
    callback?.()
  }
}
Object.assign(Element.prototype, {
  animate: () => new InstantAnimation(),
  getAnimations: () => [],
})

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  moderation.openAdminAction.mockReset()
  api.listAppeals.mockReset()
  api.denyAppeal.mockReset()
  api.getPost.mockReset()
  api.getComments.mockReset()
  toast.mockReset()
  settings.nsfwBlur = false
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
})

type AppealsPageData = ComponentProps<typeof AppealsPage>['data']

function pageData(page: {
  appeals: AppealQueueEntry[]
  cursor?: string
  awaitingLogin?: true
}): AppealsPageData {
  return {
    sessionExpired: false,
    sessionGeneration: undefined,
    lang: 'en',
    session: { authenticated: true },
    authError: null,
    ...page,
  } as unknown as AppealsPageData
}

function mountPage(page: { appeals: AppealQueueEntry[]; cursor?: string }) {
  mounted = client.mount(AppealsPage, {
    target,
    props: { data: pageData(page) },
  })
  client.flushSync()
}

/** Mounts the page with data a test can swap, as a rerun load does. */
function mountSwappablePage(page: {
  appeals: AppealQueueEntry[]
  cursor?: string
}): (next: Parameters<typeof pageData>[0]) => void {
  const controls: { setData?: (data: AppealsPageData) => void } = {}
  mounted = client.mount(AppealsPageHarness, {
    target,
    props: { initial: pageData(page), controls },
  })
  client.flushSync()
  return (next) => {
    controls.setData?.(pageData(next))
    client.flushSync()
  }
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((settle) => (resolve = settle))
  return { promise, resolve }
}

/** Lets pending promises settle, then flushes Svelte. */
async function settle(): Promise<void> {
  for (let round = 0; round < 3; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    client.flushSync()
  }
}

function collapsed(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function accessibleName(element: Element): string {
  return element.getAttribute('aria-label') ?? collapsed(element)
}

function row(appealId: string): HTMLElement | null {
  return target.querySelector<HTMLElement>(`[data-appeal-id="${appealId}"]`)
}

function rowIds(): (string | null)[] {
  return [...target.querySelectorAll('[data-appeal-id]')].map((element) =>
    element.getAttribute('data-appeal-id'),
  )
}

function buttonIn(
  scope: ParentNode | null,
  name: string,
): HTMLButtonElement | undefined {
  return [
    ...(scope?.querySelectorAll<HTMLButtonElement>('button, [role="button"]') ??
      []),
  ].find((element) => accessibleName(element) === name)
}

function click(element: HTMLElement | undefined): void {
  expect(element).toBeDefined()
  element?.click()
  client.flushSync()
}

/** Everything the viewer has been told: the page, any dialog, and toasts. */
function shownMessages(): string {
  const toasts = toast.mock.calls
    .map(([options]) =>
      typeof options === 'string'
        ? options
        : String((options as { content?: unknown } | undefined)?.content),
    )
    .join(' ')
  return `${collapsed(document.body)} ${toasts}`
}

/** The appealed media a row shows, however it is sized or proxied. */
function appealImages(scope: Element | null): HTMLImageElement[] {
  return [...(scope?.querySelectorAll('img') ?? [])].filter(
    (image) =>
      image.alt.startsWith('Appealed image') ||
      (image.getAttribute('src') ?? '').includes('media.example') ||
      (image.getAttribute('srcset') ?? '').includes('media.example'),
  )
}

const community = {
  did: 'did:plc:community' as DID,
  name: 'art',
  handle: 'c-art.coves.social' as Handle,
}

function postView(key: string, title: string): PostView {
  return {
    uri: `at://did:plc:author/social.coves.community.postv2/${key}` as AtUri,
    cid: `bafy-${key}` as CID,
    rkey: key,
    indexedAt: '2026-11-28T09:00:00.000Z',
    createdAt: '2026-11-28T09:00:00.000Z',
    author: {
      did: 'did:plc:author' as DID,
      handle: 'painter.coves.social' as Handle,
    },
    community,
    record: {
      $type: 'social.coves.community.post',
      title,
      author: 'did:plc:author',
      community: 'did:plc:community',
      createdAt: '2026-11-28T09:00:00.000Z',
    },
    embed: {
      $type: 'social.coves.embed.images#view',
      images: [
        {
          thumb: `https://media.example/appeal-${key}-thumb.jpg`,
          fullsize: `https://media.example/appeal-${key}.jpg`,
          alt: `Appealed image ${key}`,
        },
      ],
    },
  } as PostView
}

function postEntry(
  appealId: string,
  key: string,
  overrides: Partial<AppealQueueEntry> = {},
): AppealQueueEntry {
  return {
    subject:
      `at://did:plc:author/social.coves.community.postv2/${key}` as AtUri,
    subjectType: 'post',
    post: postView(key, `A painting ${key}`),
    reasons: ['appeal'],
    reportCount: 1,
    firstReportedAt: '2026-11-29T10:00:00.000Z',
    lastReportedAt: '2026-11-29T10:00:00.000Z',
    appealId,
    appealedActionId: `label-${appealId}`,
    subjectCid: `bafy-appealed-${key}` as CID,
    appealReason: 'It is a painting.',
    appellantDid: 'did:plc:author' as DID,
    ...overrides,
  }
}

const rootUri = 'at://did:plc:root/social.coves.community.postv2/r1' as AtUri
const commentUri =
  'at://did:plc:commenter/social.coves.community.comment/c1' as AtUri

function commentView(content: string, cid = 'bafy-c1'): CommentView {
  return {
    uri: commentUri,
    cid: cid as CID,
    createdAt: '2026-11-28T09:00:00.000Z',
    indexedAt: '2026-11-28T09:00:00.000Z',
    author: {
      did: 'did:plc:commenter' as DID,
      handle: 'critic.coves.social' as Handle,
    },
    record: {
      $type: 'social.coves.community.comment',
      content,
      reply: {
        root: { uri: rootUri, cid: 'bafy-r1' as CID },
        parent: { uri: rootUri, cid: 'bafy-r1' as CID },
      },
      createdAt: '2026-11-28T09:00:00.000Z',
    },
    post: { uri: rootUri, cid: 'bafy-r1' as CID },
    stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
  } as CommentView
}

function commentEntry(
  appealId: string,
  overrides: Partial<AppealQueueEntry> = {},
): AppealQueueEntry {
  return {
    subject: commentUri,
    subjectType: 'comment',
    comment: commentView('A sketch of a nude statue.'),
    reasons: ['appeal'],
    reportCount: 1,
    firstReportedAt: '2026-11-27T08:30:00.000Z',
    lastReportedAt: '2026-11-27T08:30:00.000Z',
    appealId,
    appealedActionId: `label-${appealId}`,
    subjectCid: 'bafy-appealed-c1' as CID,
    appellantDid: 'did:plc:commenter' as DID,
    ...overrides,
  }
}

/** The request the last Grant handed to openAdminAction. */
interface CapturedRetract {
  mode: string
  subject: unknown
  actionId?: string
  refresh: (subject: unknown) => Promise<unknown>
  subjectOf: (item: unknown) => unknown
  onRefreshed: (item: unknown) => void
  onSettled: (outcome: unknown) => void
}

function grant(appealId: string): CapturedRetract {
  click(buttonIn(row(appealId), 'Grant'))
  expect(moderation.openAdminAction).toHaveBeenCalledTimes(1)
  return moderation.openAdminAction.mock.calls[0]?.[0] as CapturedRetract
}

/** Deny on a row, then the confirmation's Deny appeal. */
function denyAndConfirm(appealId: string): void {
  click(buttonIn(row(appealId), 'Deny'))
  click(buttonIn(document.body, 'Deny appeal'))
}

const deniedResult = {
  appealId: '41',
  status: 'resolved',
  outcome: 'denied',
  resolvedAt: '2026-11-30T12:00:00.000Z',
}

describe('appeals queue page', () => {
  it('D3: a post entry shows its type, linked preview, author, reason and filed time', () => {
    mountPage({ appeals: [postEntry('41', 'p1')] })

    const entry = row('41')
    expect(entry).not.toBeNull()
    expect(
      [...(entry?.querySelectorAll('*') ?? [])].some(
        (element) => collapsed(element) === 'Post',
      ),
    ).toBe(true)
    const preview = [...(entry?.querySelectorAll('a') ?? [])].find((link) =>
      collapsed(link).includes('A painting p1'),
    )
    expect(preview?.getAttribute('href')).toBe(
      '/c/art.coves.social/post/painter.coves.social/p1',
    )
    expect(collapsed(entry)).toContain('painter.coves.social')
    expect(collapsed(entry)).toContain('It is a painting.')
    expect(
      entry?.querySelector('time[datetime="2026-11-29T10:00:00.000Z"]'),
    ).not.toBeNull()
  })

  it('D3: a comment entry links through its root post, named by the repo DID, and says when no reason was given', () => {
    mountPage({ appeals: [commentEntry('42')] })

    const entry = row('42')
    expect(entry).not.toBeNull()
    expect(
      [...(entry?.querySelectorAll('*') ?? [])].some(
        (element) => collapsed(element) === 'Comment',
      ),
    ).toBe(true)
    const preview = [...(entry?.querySelectorAll('a') ?? [])].find((link) =>
      collapsed(link).includes('A sketch of a nude statue.'),
    )
    expect(preview?.getAttribute('href')).toBe(
      '/c/did%3Aplc%3Aroot/post/did%3Aplc%3Aroot/r1/comment/critic.coves.social/c1',
    )
    expect(collapsed(entry)).toContain('critic.coves.social')
    expect(collapsed(entry)).toContain('No reason given')
    expect(
      entry?.querySelector('time[datetime="2026-11-27T08:30:00.000Z"]'),
    ).not.toBeNull()
  })

  it('D3: preview images stay out of the page until their own row is revealed, even with blurring off', () => {
    expect(settings.nsfwBlur, 'precondition: blurring off').toBe(false)
    mountPage({
      appeals: [postEntry('41', 'p1'), postEntry('43', 'p3')],
    })

    expect(appealImages(row('41'))).toHaveLength(0)
    expect(appealImages(row('43'))).toHaveLength(0)

    click(buttonIn(row('41'), 'Show sensitive content'))

    expect(
      row('41')?.querySelector('img[alt="Appealed image p1"]'),
    ).not.toBeNull()
    expect(appealImages(row('43'))).toHaveLength(0)
  })

  it('D3: an empty queue says there are no open appeals', () => {
    mountPage({ appeals: [] })

    expect(collapsed(target)).toContain('No open appeals.')
    expect(rowIds()).toEqual([])
  })

  it.each<{ name: string; entry: AppealQueueEntry }>([
    {
      name: 'a post served as removed',
      entry: postEntry('50', 'p50', { post: undefined, postState: 'removed' }),
    },
    {
      name: 'a post with no view',
      entry: postEntry('50', 'p50', { post: undefined }),
    },
    {
      name: 'a comment whose author is blocked',
      entry: commentEntry('50', {
        comment: undefined,
        commentState: 'blocked',
      }),
    },
    {
      name: 'a comment with no view',
      entry: commentEntry('50', { comment: undefined }),
    },
    {
      name: 'a deleted comment tombstone',
      entry: commentEntry('50', {
        comment: {
          uri: commentUri,
          cid: 'bafy-c1' as CID,
          createdAt: '2026-11-28T09:00:00.000Z',
          indexedAt: '2026-11-28T09:00:00.000Z',
          isDeleted: true,
          post: { uri: rootUri, cid: 'bafy-r1' as CID },
          stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
        } as CommentView,
      }),
    },
  ])(
    'D3: $name shows a placeholder naming the subject URI and keeps Grant and Deny',
    ({ entry }) => {
      mountPage({ appeals: [entry] })

      const shown = row('50')
      expect(shown).not.toBeNull()
      const subjectLink = [...(shown?.querySelectorAll('a') ?? [])].find(
        (link) =>
          decodeURIComponent(link.getAttribute('href') ?? '').includes(
            entry.subject,
          ) || collapsed(link).includes(entry.subject),
      )
      // With no route to build (a comment with no known root), F12 shows the
      // URI as text instead of a link.
      expect(
        subjectLink !== undefined || collapsed(shown).includes(entry.subject),
      ).toBe(true)
      expect(collapsed(shown)).not.toContain('A painting')
      expect(collapsed(shown)).not.toContain('A sketch of a nude statue.')
      expect(buttonIn(shown, 'Grant')).toBeDefined()
      expect(buttonIn(shown, 'Deny')).toBeDefined()
    },
  )

  it('D4: Grant on a post opens the retract of the appealed label on the appealed version', () => {
    mountPage({ appeals: [postEntry('41', 'p1')] })

    const request = grant('41')

    expect(request.mode).toBe('retract')
    expect(request.subject).toEqual({
      kind: 'post',
      uri: 'at://did:plc:author/social.coves.community.postv2/p1',
      cid: 'bafy-appealed-p1',
    })
    expect(request.actionId).toBe('label-41')
  })

  it('D4: Grant on an unavailable post still retracts from its URI and appealed version', () => {
    mountPage({
      appeals: [
        postEntry('50', 'p50', { post: undefined, postState: 'moderated' }),
      ],
    })

    const request = grant('50')

    expect(request.mode).toBe('retract')
    expect(request.subject).toEqual({
      kind: 'post',
      uri: 'at://did:plc:author/social.coves.community.postv2/p50',
      cid: 'bafy-appealed-p50',
    })
    expect(request.actionId).toBe('label-50')
  })

  it('D4: the post retract rereads the post and shows the reread preview', async () => {
    mountPage({ appeals: [postEntry('41', 'p1')] })
    const request = grant('41')
    const reread = {
      ...postView('p1', 'Retitled painting'),
      cid: 'bafy-reread' as CID,
    }
    api.getPost.mockResolvedValue(reread)

    const item = await request.refresh(request.subject)

    expect(api.getPost).toHaveBeenCalledWith(
      'at://did:plc:author/social.coves.community.postv2/p1',
    )
    expect(request.subjectOf(item)).toEqual({
      kind: 'post',
      uri: 'at://did:plc:author/social.coves.community.postv2/p1',
      cid: 'bafy-reread',
    })
    request.onRefreshed(item)
    client.flushSync()
    expect(collapsed(row('41'))).toContain('Retitled painting')
  })

  it('D4: the comment retract rereads the comment through its root post and shows the reread preview', async () => {
    mountPage({ appeals: [commentEntry('42')] })
    const request = grant('42')
    expect(request.mode).toBe('retract')
    expect(request.subject).toEqual({
      kind: 'comment',
      uri: commentUri,
      cid: 'bafy-appealed-c1',
    })
    expect(request.actionId).toBe('label-42')
    api.getComments.mockResolvedValue({
      comments: [
        { comment: commentView('A reworded sketch note.', 'bafy-c1-reread') },
      ],
    })

    const item = await request.refresh(request.subject)

    expect(api.getComments).toHaveBeenCalledWith(
      expect.objectContaining({ post: rootUri, parentRkey: 'c1' }),
    )
    expect(request.subjectOf(item)).toEqual({
      kind: 'comment',
      uri: commentUri,
      cid: 'bafy-c1-reread',
    })
    request.onRefreshed(item)
    client.flushSync()
    expect(collapsed(row('42'))).toContain('A reworded sketch note.')
  })

  it.each([
    {
      code: 'Applied',
      outcome: {
        code: 'Applied',
        item: { kind: 'live', post: postView('p1', 'A painting p1') },
        result: {},
      },
    },
    {
      code: 'Unchanged',
      outcome: {
        code: 'Unchanged',
        item: { kind: 'live', post: postView('p1', 'A painting p1') },
        result: {},
      },
    },
    {
      code: 'AppliedRefreshFailed',
      outcome: {
        code: 'AppliedRefreshFailed',
        state: { version: 'v2' },
        result: {},
      },
    },
  ])(
    'D4: a settled $code grant removes only that entry and tells the admin',
    ({ outcome }) => {
      mountPage({
        appeals: [postEntry('41', 'p1'), postEntry('43', 'p3')],
      })
      const request = grant('41')

      request.onSettled(outcome)
      client.flushSync()

      expect(rowIds()).toEqual(['43'])
      expect(toast).toHaveBeenCalled()
    },
  )

  it('D5: Deny asks first; Cancel sends nothing and keeps the entry', () => {
    mountPage({ appeals: [postEntry('41', 'p1')] })

    click(buttonIn(row('41'), 'Deny'))
    expect(api.denyAppeal).not.toHaveBeenCalled()
    click(buttonIn(document.body, 'Cancel'))

    expect(api.denyAppeal).not.toHaveBeenCalled()
    expect(buttonIn(document.body, 'Deny appeal')).toBeUndefined()
    expect(rowIds()).toEqual(['41'])
    expect(moderation.openAdminAction).not.toHaveBeenCalled()
  })

  it('D5: a confirmed Deny sends the appeal id with a key, removes the entry, and never retracts', async () => {
    mountPage({
      appeals: [postEntry('41', 'p1'), postEntry('43', 'p3')],
    })
    api.denyAppeal.mockResolvedValue(deniedResult)

    denyAndConfirm('41')
    await settle()

    expect(api.denyAppeal).toHaveBeenCalledTimes(1)
    const input = api.denyAppeal.mock.calls[0]?.[0] as {
      appealId: string
      idempotencyKey: string
    }
    expect(input.appealId).toBe('41')
    expect(input.idempotencyKey).toEqual(expect.any(String))
    expect(input.idempotencyKey).not.toBe('')
    expect(rowIds()).toEqual(['43'])
    expect(moderation.openAdminAction).not.toHaveBeenCalled()
  })

  it('D5: a network failure keeps the entry with an error and Retry, and Retry reuses the same key', async () => {
    mountPage({ appeals: [postEntry('41', 'p1')] })
    api.denyAppeal.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    denyAndConfirm('41')
    await settle()

    expect(rowIds()).toEqual(['41'])
    expect(row('41')?.querySelector('[role="alert"]')).not.toBeNull()
    api.denyAppeal.mockResolvedValueOnce(deniedResult)
    click(buttonIn(row('41'), 'Retry'))
    await settle()

    expect(api.denyAppeal).toHaveBeenCalledTimes(2)
    const first = api.denyAppeal.mock.calls[0]?.[0] as {
      appealId: string
      idempotencyKey: string
    }
    const second = api.denyAppeal.mock.calls[1]?.[0] as {
      appealId: string
      idempotencyKey: string
    }
    expect(second.appealId).toBe('41')
    expect(second.idempotencyKey).toBe(first.idempotencyKey)
    expect(rowIds()).toEqual([])
    expect(moderation.openAdminAction).not.toHaveBeenCalled()
  })

  it.each(['AppealAlreadyResolved', 'AppealNotFound'])(
    'D5: %s says the appeal was already decided and removes the entry',
    async (errorName) => {
      mountPage({
        appeals: [postEntry('41', 'p1'), postEntry('43', 'p3')],
      })
      api.denyAppeal.mockRejectedValue(
        new XrpcError(400, errorName, 'already decided'),
      )

      denyAndConfirm('41')
      await settle()

      expect(shownMessages()).toContain('This appeal was already decided.')
      expect(rowIds()).toEqual(['43'])
    },
  )

  it('D6: Load more appends the next pages by cursor until none is left', async () => {
    mountPage({ appeals: [postEntry('41', 'p1')], cursor: 'c-2' })
    api.listAppeals
      .mockResolvedValueOnce({
        appeals: [postEntry('43', 'p3')],
        cursor: 'c-3',
      })
      .mockResolvedValueOnce({ appeals: [commentEntry('44')] })

    click(buttonIn(target, 'Load more'))
    await settle()

    expect(api.listAppeals).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: 'c-2' }),
    )
    expect(rowIds()).toEqual(['41', '43'])

    click(buttonIn(target, 'Load more'))
    await settle()

    expect(api.listAppeals).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: 'c-3' }),
    )
    expect(rowIds()).toEqual(['41', '43', '44'])
    expect(buttonIn(target, 'Load more')).toBeUndefined()
  })

  it('D6: Load more is absent when the first page has no cursor', () => {
    mountPage({ appeals: [postEntry('41', 'p1')] })

    expect(buttonIn(target, 'Load more')).toBeUndefined()
  })
})

function commentTombstone(): CommentView {
  return {
    uri: commentUri,
    cid: 'bafy-c1' as CID,
    createdAt: '2026-11-28T09:00:00.000Z',
    indexedAt: '2026-11-28T09:00:00.000Z',
    isDeleted: true,
    post: { uri: rootUri, cid: 'bafy-r1' as CID },
    stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
  } as CommentView
}

describe('appeals queue review fixes', () => {
  it('F1: a grant whose appealed label is no longer current says the appeal was already decided and removes the entry', () => {
    mountPage({ appeals: [postEntry('41', 'p1'), postEntry('43', 'p3')] })
    const request = grant('41')

    request.onSettled({
      code: 'DecisionChanged',
      item: { kind: 'live', post: postView('p1', 'A painting p1') },
      state: { version: 'v5' },
    })
    client.flushSync()

    expect(shownMessages()).toContain('This appeal was already decided.')
    expect(rowIds()).toEqual(['43'])
  })

  it.each<{ name: string; entry: AppealQueueEntry }>([
    {
      name: 'no comment view',
      entry: commentEntry('50', { comment: undefined }),
    },
    {
      name: 'a blocked comment',
      entry: commentEntry('50', {
        comment: undefined,
        commentState: 'blocked',
      }),
    },
  ])(
    'F2: Grant on $name rereads without failing and keeps its comment subject',
    async ({ entry }) => {
      mountPage({ appeals: [entry] })
      const request = grant('50')

      const item = await request.refresh(request.subject)

      expect(request.subjectOf(item)).toMatchObject({
        kind: 'comment',
        uri: commentUri,
      })
      request.onRefreshed(item)
      client.flushSync()
      expect(buttonIn(row('50'), 'Grant')).toBeDefined()
    },
  )

  it('F3: a post queued as removed shows its preview once the grant rereads it live', async () => {
    mountPage({
      appeals: [
        postEntry('50', 'p50', { post: undefined, postState: 'removed' }),
      ],
    })
    const request = grant('50')
    api.getPost.mockResolvedValue(postView('p50', 'A restored painting'))

    const item = await request.refresh(request.subject)
    request.onRefreshed(item)
    client.flushSync()

    expect(collapsed(row('50'))).toContain('A restored painting')
  })

  it('F3: a comment queued as removed shows its preview once the grant rereads it live', async () => {
    mountPage({
      appeals: [
        commentEntry('50', {
          comment: commentTombstone(),
          commentState: 'removed',
        }),
      ],
    })
    const request = grant('50')
    api.getComments.mockResolvedValue({
      comments: [{ comment: commentView('A restored sketch note.') }],
    })

    const item = await request.refresh(request.subject)
    request.onRefreshed(item)
    client.flushSync()

    expect(collapsed(row('50'))).toContain('A restored sketch note.')
  })

  it('F9: a page emptied by decisions with more to load offers Load more, not an empty queue', () => {
    mountPage({ appeals: [postEntry('41', 'p1')], cursor: 'c-2' })
    const request = grant('41')

    request.onSettled({
      code: 'Applied',
      item: { kind: 'live', post: postView('p1', 'A painting p1') },
      result: {},
    })
    client.flushSync()

    expect(rowIds()).toEqual([])
    expect(collapsed(target)).not.toContain('No open appeals.')
    expect(buttonIn(target, 'Load more')).toBeDefined()
  })

  it.each<{
    name: string
    next: { appeals: AppealQueueEntry[]; awaitingLogin?: true }
    rows: string[]
  }>([
    {
      name: 'awaiting login',
      next: { appeals: [], awaitingLogin: true },
      rows: [],
    },
    {
      name: 'a fresh last page',
      next: { appeals: [postEntry('45', 'p45')] },
      rows: ['45'],
    },
  ])(
    'F9: a Load more answer that arrives after the data changed to $name is dropped',
    async ({ next, rows }) => {
      const setData = mountSwappablePage({
        appeals: [postEntry('41', 'p1')],
        cursor: 'c-2',
      })
      const pending = deferred<ListAppealsOutput>()
      api.listAppeals.mockReturnValueOnce(pending.promise)

      click(buttonIn(target, 'Load more'))
      setData(next)
      pending.resolve({ appeals: [postEntry('43', 'p3')], cursor: 'c-3' })
      await settle()

      expect(rowIds()).toEqual(rows)
      expect(buttonIn(target, 'Load more')).toBeUndefined()
    },
  )

  it('F9: a Load more failure message clears when the page data changes', async () => {
    const setData = mountSwappablePage({
      appeals: [postEntry('41', 'p1')],
      cursor: 'c-2',
    })
    api.listAppeals.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    click(buttonIn(target, 'Load more'))
    await settle()
    expect(target.querySelector('[role="alert"]')).not.toBeNull()

    setData({ appeals: [postEntry('45', 'p45')] })

    expect(target.querySelector('[role="alert"]')).toBeNull()
  })

  it('F10: while a Deny outcome is unknown, Grant opens nothing', async () => {
    mountPage({ appeals: [postEntry('41', 'p1')] })
    api.denyAppeal.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    denyAndConfirm('41')
    await settle()
    expect(buttonIn(row('41'), 'Retry')).toBeDefined()

    buttonIn(row('41'), 'Grant')?.click()
    client.flushSync()

    expect(moderation.openAdminAction).not.toHaveBeenCalled()
  })

  it('F11: an entry of an unknown subject type offers no Grant and keeps Deny', () => {
    mountPage({
      appeals: [postEntry('60', 'p60', { subjectType: 'community' })],
    })

    expect(buttonIn(row('60'), 'Grant')).toBeUndefined()
    expect(buttonIn(row('60'), 'Deny')).toBeDefined()
  })

  it.each<{ name: string; entry: AppealQueueEntry }>([
    {
      name: 'no comment view',
      entry: commentEntry('50', { comment: undefined }),
    },
    {
      name: 'a blocked comment',
      entry: commentEntry('50', {
        comment: undefined,
        commentState: 'blocked',
      }),
    },
  ])(
    'F12: $name with no route to it shows the subject URI as text, never as a link',
    ({ entry }) => {
      mountPage({ appeals: [entry] })

      const shown = row('50')
      expect(collapsed(shown)).toContain(commentUri)
      expect(shown?.querySelector('a[href^="at:"]')).toBeNull()
      expect(
        [...(shown?.querySelectorAll('a') ?? [])].map(
          (link) => link.getAttribute('href')?.startsWith('/') ?? false,
        ),
      ).not.toContain(false)
    },
  )

  it('F14: the Deny confirmation takes focus, and Cancel returns it to Deny', async () => {
    mountPage({ appeals: [postEntry('41', 'p1')] })
    const deny = buttonIn(row('41'), 'Deny')
    deny?.focus()

    click(deny)
    await settle()
    expect(document.activeElement).toBe(buttonIn(document.body, 'Deny appeal'))

    click(buttonIn(document.body, 'Cancel'))
    await settle()
    expect(document.activeElement).toBe(buttonIn(row('41'), 'Deny'))
  })
})
