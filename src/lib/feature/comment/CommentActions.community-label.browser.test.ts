// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  CommentView,
  CommunityModerationState,
  ModerationSubjectState,
  PostView,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import en from '$lib/app/state/i18n/en.json'
import type { PostLinkRef } from '$lib/feature/post'
import {
  actAsGroup,
  anyDialog,
  checkedAuthority,
  dialogButton,
  menuItemsLabelled,
  sectionHeadingOf,
} from '$lib/feature/post/community-moderation.test-helpers'
import type { DID, Handle } from '$lib/types/atproto'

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
  sessionExpired: false,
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
  labelCommunityContent: vi.fn<CovesClient['labelCommunityContent']>(),
  retractCommunityContentLabel:
    vi.fn<CovesClient['retractCommunityContentLabel']>(),
  getSubjectState: vi.fn<CovesClient['getSubjectState']>(),
  labelContent: vi.fn<CovesClient['labelContent']>(),
  retractContentLabel: vi.fn<CovesClient['retractContentLabel']>(),
  getComments: vi.fn<CovesClient['getComments']>(),
  createVote: vi.fn<CovesClient['createVote']>(),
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

const wait = { timeout: 5_000, interval: 5 }
// Approved product wording (Q-02a) for both community and Coves retraction.
const REMOVE_NSFW_LABEL = 'Remove NSFW label'
const MARK_NSFW = 'moderation.adminAction.label.menu'
const EDITED_CONTENT = 'Edited comment text after the change'

const communityDid = 'did:plc:community' as DID
const postUri =
  'at://did:plc:postauthor/social.coves.community.post/one' as AtUri
const commentUri =
  'at://did:plc:commentauthor/social.coves.community.comment/target' as AtUri
const postRef = { uri: postUri, cid: 'bafypostone' as CID }
const linkedPost: PostLinkRef = {
  uri: postUri,
  community: { did: communityDid, name: 'community' },
}
const post: PostView = {
  ...postRef,
  rkey: 'one',
  indexedAt: '2026-10-01T00:00:00Z',
  createdAt: '2026-10-01T00:00:00Z',
  author: {
    did: 'did:plc:postauthor' as DID,
    handle: 'postauthor.test' as Handle,
  },
  community: { did: communityDid, name: 'community' },
}

function liveComment(viewer?: CommentView['viewer']): CommentView {
  return {
    uri: commentUri,
    cid: 'bafycommenttarget' as CID,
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
      content: 'A comment to mark',
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-10-02T00:00:00Z',
    },
    ...(viewer ? { viewer } : {}),
  }
}

/** The comment at CID2 after its author edited the text. */
function editedComment(viewer?: CommentView['viewer']): CommentView {
  return {
    ...liveComment(viewer),
    cid: 'bafycommenttwo' as CID,
    record: {
      $type: 'social.coves.community.comment',
      content: EDITED_CONTENT,
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-10-02T00:00:00Z',
    },
  }
}

function removedByCommunity(viewer?: CommentView['viewer']): CommentView {
  return {
    ...liveComment(viewer),
    author: {
      did: 'did:plc:commentauthor' as DID,
      handle: 'handle.invalid' as Handle,
    },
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
  }
}

function deletedByAuthor(viewer?: CommentView['viewer']): CommentView {
  return {
    ...removedByCommunity(viewer),
    deletionReason: 'author',
    moderation: { state: 'clear' },
  }
}

function communityState(removed: boolean): CommunityModerationState {
  return {
    community: communityDid,
    subject: commentUri,
    kind: 'comment',
    version: 7,
    comment: { removed },
  }
}

const instanceLabelState: ModerationSubjectState = {
  subject: commentUri,
  version: 'v1',
  recordState: 'present',
  currentSubject: { uri: commentUri, cid: 'bafycommenttarget' as CID },
  moderation: { state: 'clear' },
}
const instanceRetractState: ModerationSubjectState = {
  ...instanceLabelState,
  version: 'v4',
  moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
  localLabels: [
    {
      value: 'nsfw',
      action: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l1' },
    },
  ],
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
  profile.sessionExpired = false
  toast.mockReset()
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.getActorRoles.mockResolvedValue({
    actor: 'did:plc:moderator' as DID,
    roles: [],
  })
  apiMocks.getCommunityState.mockResolvedValue(communityState(false))
  apiMocks.labelCommunityContent.mockResolvedValue({
    uri: commentUri,
    version: 8,
    actionId: 'action-1',
    alreadyApplied: false,
  })
  apiMocks.retractCommunityContentLabel.mockResolvedValue({
    uri: commentUri,
    version: 8,
    actionId: 'action-2',
    alreadyApplied: false,
  })
  apiMocks.labelContent.mockResolvedValue({
    outcome: 'applied',
    state: {
      ...instanceLabelState,
      moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
    },
  })
  apiMocks.retractContentLabel.mockResolvedValue({
    outcome: 'applied',
    state: {
      ...instanceRetractState,
      moderation: { state: 'clear' },
      localLabels: [],
    },
  })
  apiMocks.getComments.mockResolvedValue({
    post,
    comments: [{ comment: liveComment() }],
  })
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  modalsTarget = document.createElement('div')
  document.body.append(target, modalsTarget)
}, 30_000)

afterEach(async () => {
  const components = mounted
  mounted = []
  for (const component of components) {
    await client.unmount(component, { outro: false })
  }
  target.remove()
  modalsTarget.remove()
  const { feeds } = await import('$lib/feature/feeds/feed.svelte')
  feeds.clear()
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  // Closes every slot, including any the authority choice adds.
  for (const slot of Object.values(modals) as { open: boolean }[]) {
    slot.open = false
  }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The English value at a dotted key, or undefined when there is none. */
function englishAt(key: string): string | undefined {
  const value = key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        typeof node === 'object' && node !== null
          ? Reflect.get(node, part)
          : undefined,
      en,
    )
  return typeof value === 'string' ? value : undefined
}

// The English string for a key, read at test time; a missing key fails here.
function english(key: string): string {
  const value = englishAt(key)
  expect(value, `Missing English translation for ${key}`).toEqual(
    expect.any(String),
  )
  return String(value)
}

/** Mounts the comment and the real moderation modals; returns the current row. */
async function mountComment(
  initialComment: CommentView,
): Promise<() => CommentView> {
  const Harness = (await import('./CommentActions.test-harness.svelte')).default
  const ModerationModals = (
    await import('$lib/feature/moderation/ModerationModals.svelte')
  ).default
  const harness = client.mount(Harness, {
    target,
    props: { initialComment, post: linkedPost },
    intro: false,
  })
  mounted.push(
    harness,
    client.mount(ModerationModals, { target: modalsTarget, intro: false }),
  )
  client.flushSync()
  const currentComment = (harness as { currentComment?: () => CommentView })
    .currentComment
  if (!currentComment) throw new Error('Harness missing currentComment')
  return currentComment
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
  return await vi.waitFor(() => {
    client.flushSync()
    const menu = openMenuElement()
    if (!menu?.textContent?.includes(english('moderation.report'))) {
      throw new Error('Menu not open')
    }
    return menu
  }, wait)
}

/** The single menu item labelled `label`, failing when there is not exactly one. */
async function onlyMenuItem(
  label: string,
): Promise<{ menu: Element; item: HTMLButtonElement }> {
  const menu = await openMenu()
  const items = menuItemsLabelled(menu, label)
  expect(items, `exactly one ${label} item`).toHaveLength(1)
  const [item] = items
  if (!item) throw new Error(`Missing ${label} item`)
  return { menu, item }
}

async function expectToast(type: string, content: string): Promise<void> {
  await vi.waitFor(
    () =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ type, content }),
      ),
    wait,
  )
}

/** The button in `dialog` whose text is `text`, if any. */
function findButton(
  dialog: HTMLElement,
  text: string,
): HTMLButtonElement | undefined {
  return [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === text,
  )
}

/** Waits for the open dialog to show `message` and returns it. */
async function dialogShowing(message: string): Promise<HTMLElement> {
  const dialog = await anyDialog()
  await vi.waitFor(() => {
    client.flushSync()
    expect(dialog.textContent).toContain(message)
  }, wait)
  return dialog
}

/** In the open authority choice, acts as the authority labelled `authority`. */
async function actAs(dialog: HTMLElement, authority: string): Promise<void> {
  await vi.waitFor(() => {
    client.flushSync()
    expect(checkedAuthority(dialog)).toBeDefined()
  }, wait)
  const radio = [
    ...(actAsGroup(dialog)?.querySelectorAll<HTMLInputElement>(
      'input[type="radio"]',
    ) ?? []),
  ].find((input) =>
    [...(input.labels ?? [])].some(
      (label) => label.textContent?.trim() === authority,
    ),
  )
  expect(radio, `Expected an Act as option labelled ${authority}`).toBeDefined()
  radio?.click()
  client.flushSync()
}

const firstMarkInput = {
  subject: commentUri,
  cid: 'bafycommenttarget',
  labelValue: 'nsfw',
  expectedVersion: 7,
  idempotencyKey: expect.any(String),
}

const markableViewer: CommentView['viewer'] = {
  moderation: [],
  communityModeration: ['remove', 'ban-author', 'label'],
}

/** Mounts a markable comment and taps Community "Mark NSFW". */
async function tapMarkNsfw(): Promise<void> {
  await mountComment(liveComment(markableViewer))
  const { menu, item } = await onlyMenuItem(english(MARK_NSFW))
  expect(sectionHeadingOf(menu, item)).toBe(
    english('moderation.menuSection.community'),
  )
  item.click()
}

describe('community-only Mark NSFW and Remove NSFW label from the comment menu', () => {
  it('B10: one tap on Mark NSFW sends labelCommunityContent for the comment without a dialog, re-reads it and toasts', async () => {
    // The dialog loads lazily, so its DOM can lag an open request; the modal
    // state shows whether one was opened.
    const { modals } = await import('$lib/feature/moderation/moderation.svelte')
    let dialogOpenWhileSending: boolean | undefined
    apiMocks.labelCommunityContent.mockImplementation(async () => {
      dialogOpenWhileSending = modals.communityAction.open
      return { uri: commentUri, version: 8, alreadyApplied: false }
    })

    await tapMarkNsfw()

    await expectToast(
      'success',
      english('moderation.communityAction.label.comment.applied'),
    )
    expect(apiMocks.getCommunityState).toHaveBeenCalledWith({
      subject: commentUri,
    })
    expect(apiMocks.labelCommunityContent.mock.calls).toEqual([
      [firstMarkInput],
    ])
    expect(apiMocks.getComments).toHaveBeenCalledWith(
      expect.objectContaining({ post: postUri }),
    )
    expect(
      dialogOpenWhileSending,
      'no dialog opened while the mark is sent',
    ).toBe(false)
    client.flushSync()
    expect(
      modals.communityAction.open,
      'no dialog open after the mark settles',
    ).toBe(false)
  }, 30_000)

  it('B10: a Remove NSFW label whose re-read fails keeps the live comment and warns that the view could not refresh', async () => {
    apiMocks.getComments.mockRejectedValue(new TypeError('network down'))
    const currentComment = await mountComment(
      liveComment({
        moderation: [],
        communityModeration: ['remove', 'ban-author', 'retract-label'],
      }),
    )

    const { item } = await onlyMenuItem(REMOVE_NSFW_LABEL)
    item.click()
    const dialog = await anyDialog()
    dialogButton(
      dialog,
      english('moderation.communityAction.retractLabel.confirm'),
    ).click()

    await expectToast(
      'warning',
      english('moderation.communityAction.retractLabel.comment.refreshFailed'),
    )
    client.flushSync()
    const comment = currentComment()
    expect(comment).toMatchObject({
      uri: commentUri,
      cid: 'bafycommenttarget',
      author: { handle: 'commentauthor.test' },
      record: { content: 'A comment to mark' },
    })
    expect(
      'localState' in comment,
      'not turned into a restored placeholder',
    ).toBe(false)
    expect(comment.isDeleted ?? false).toBe(false)
  }, 30_000)

  it('B10: Remove NSFW label opens the retract-label dialog and Confirm sends retractCommunityContentLabel without a cid', async () => {
    await mountComment(
      liveComment({
        moderation: [],
        communityModeration: ['remove', 'ban-author', 'retract-label'],
      }),
    )

    const { menu, item } = await onlyMenuItem(REMOVE_NSFW_LABEL)
    expect(sectionHeadingOf(menu, item)).toBe(
      english('moderation.menuSection.community'),
    )
    item.click()
    const dialog = await anyDialog()
    dialogButton(
      dialog,
      english('moderation.communityAction.retractLabel.confirm'),
    ).click()

    await expectToast(
      'success',
      english('moderation.communityAction.retractLabel.comment.applied'),
    )
    expect(apiMocks.retractCommunityContentLabel.mock.calls).toEqual([
      [
        {
          subject: commentUri,
          labelValue: 'nsfw',
          expectedVersion: 7,
          idempotencyKey: expect.any(String),
        },
      ],
    ])
  }, 30_000)
})

describe('comment Mark NSFW settled outcomes', () => {
  it.each([
    {
      outcome: 'Applied',
      alreadyApplied: false,
      refreshFails: false,
      toastType: 'success',
      toastKey: 'moderation.communityAction.label.comment.applied',
    },
    {
      outcome: 'AlreadyApplied',
      alreadyApplied: true,
      refreshFails: false,
      toastType: 'success',
      toastKey: 'moderation.communityAction.label.comment.alreadyApplied',
    },
    {
      outcome: 'AppliedRefreshFailed',
      alreadyApplied: false,
      refreshFails: true,
      toastType: 'warning',
      toastKey: 'moderation.communityAction.label.comment.refreshFailed',
    },
  ])(
    'B10c: a mark that settles $outcome clears cached feeds and toasts $toastKey',
    async ({ alreadyApplied, refreshFails, toastType, toastKey }) => {
      const { feeds } = await import('$lib/feature/feeds/feed.svelte')
      feeds.set('/c/[handle=handle]/post/[owner=actor]/[rkey]', {} as never)
      apiMocks.labelCommunityContent.mockResolvedValue({
        uri: commentUri,
        version: alreadyApplied ? 7 : 8,
        alreadyApplied,
      })
      if (refreshFails) {
        apiMocks.getComments.mockRejectedValue(new TypeError('network down'))
      }
      const currentComment = await mountComment(liveComment(markableViewer))
      const { item } = await onlyMenuItem(english(MARK_NSFW))
      item.click()

      await expectToast(toastType, english(toastKey))
      expect(apiMocks.labelCommunityContent.mock.calls).toEqual([
        [firstMarkInput],
      ])
      expect(feeds.size).toBe(0)
      if (refreshFails) {
        // Until a re-read, neither authority's tokens are known to apply, so
        // the menu no longer offers Mark NSFW for the marked comment.
        client.flushSync()
        expect(currentComment()).toMatchObject({
          uri: commentUri,
          record: { content: 'A comment to mark' },
          viewer: { moderation: [], communityModeration: [] },
        })
      }
    },
    30_000,
  )
})

describe('Remove NSFW label refresh failure after a vote', () => {
  it('B10d: a vote cast while the retract dialog is open survives a failed re-read', async () => {
    apiMocks.createVote.mockResolvedValue({
      uri: 'at://did:plc:moderator/social.coves.feed.vote/v1' as AtUri,
      cid: 'bafyvote' as CID,
    })
    apiMocks.getComments.mockRejectedValue(new TypeError('network down'))
    const currentComment = await mountComment(
      liveComment({
        moderation: [],
        communityModeration: ['remove', 'ban-author', 'retract-label'],
      }),
    )

    const { item } = await onlyMenuItem(REMOVE_NSFW_LABEL)
    item.click()
    const dialog = await anyDialog()
    const upvote = target.querySelector<HTMLButtonElement>(
      `[aria-label="${english('aria.vote.group')}"] button[aria-pressed]`,
    )
    if (!upvote) throw new Error('Missing upvote button')
    upvote.click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(apiMocks.createVote).toHaveBeenCalled()
      expect(currentComment().viewer?.vote).toBe('up')
    }, wait)

    dialogButton(
      dialog,
      english('moderation.communityAction.retractLabel.confirm'),
    ).click()

    await expectToast(
      'warning',
      english('moderation.communityAction.retractLabel.comment.refreshFailed'),
    )
    client.flushSync()
    expect(currentComment().viewer).toMatchObject({
      vote: 'up',
      moderation: [],
      communityModeration: [],
    })
  }, 30_000)
})

describe('Mark NSFW and Remove NSFW label on a comment for an admin who also moderates', () => {
  const markCommunity = {
    procedure: 'labelCommunityContent',
    input: firstMarkInput,
  } as const
  const markInstance = {
    procedure: 'labelContent',
    input: {
      subject: { uri: commentUri, cid: 'bafycommenttarget' },
      labelValue: 'nsfw',
      expectedVersion: 'v1',
      idempotencyKey: expect.any(String),
    },
  } as const
  const retractCommunity = {
    procedure: 'retractCommunityContentLabel',
    input: {
      subject: commentUri,
      labelValue: 'nsfw',
      expectedVersion: 7,
      idempotencyKey: expect.any(String),
    },
  } as const
  const retractInstance = {
    procedure: 'retractContentLabel',
    input: {
      actionId: 'l1',
      expectedVersion: 'v4',
      idempotencyKey: expect.any(String),
      reviewedSubject: { uri: commentUri, cid: 'bafycommenttarget' },
    },
  } as const
  const communityCalls = [
    'labelCommunityContent',
    'retractCommunityContentLabel',
  ] as const
  const instanceCalls = ['labelContent', 'retractContentLabel'] as const

  it.each([
    {
      name: 'mark as the community',
      token: 'label',
      menuLabel: () => english(MARK_NSFW),
      authority: 'Community',
      confirmKey: 'moderation.communityAction.label.confirm',
      instanceState: instanceLabelState,
      sent: markCommunity,
      unsent: instanceCalls,
    },
    {
      name: 'mark as Coves',
      token: 'label',
      menuLabel: () => english(MARK_NSFW),
      authority: 'Coves admin',
      confirmKey: 'moderation.adminAction.label.confirm',
      instanceState: instanceLabelState,
      sent: markInstance,
      unsent: communityCalls,
    },
    {
      name: 'retract as the community',
      token: 'retract-label',
      menuLabel: () => REMOVE_NSFW_LABEL,
      authority: 'Community',
      confirmKey: 'moderation.communityAction.retractLabel.confirm',
      instanceState: instanceRetractState,
      sent: retractCommunity,
      unsent: instanceCalls,
    },
    {
      name: 'retract as Coves',
      token: 'retract-label',
      menuLabel: () => REMOVE_NSFW_LABEL,
      authority: 'Coves admin',
      confirmKey: 'moderation.adminAction.retract.confirm',
      instanceState: instanceRetractState,
      sent: retractInstance,
      unsent: communityCalls,
    },
  ] as const)(
    'B11: $name shows one item in the Moderation section and Confirm sends $sent.procedure',
    async ({
      token,
      menuLabel,
      authority,
      confirmKey,
      instanceState,
      sent,
      unsent,
    }) => {
      apiMocks.getSubjectState.mockResolvedValue({ state: instanceState })
      await mountComment(
        liveComment({
          moderation: [token],
          communityModeration: ['remove', 'ban-author', token],
        }),
      )

      const { menu, item } = await onlyMenuItem(menuLabel())
      expect(sectionHeadingOf(menu, item)).toBe(
        english('moderation.menuSection.moderation'),
      )
      item.click()
      const dialog = await anyDialog()
      await actAs(dialog, authority)
      dialogButton(dialog, english(confirmKey)).click()

      await vi.waitFor(() => {
        client.flushSync()
        expect(apiMocks[sent.procedure].mock.calls).toEqual([[sent.input]])
      }, wait)
      for (const procedure of unsent) {
        expect(apiMocks[procedure]).not.toHaveBeenCalled()
      }
    },
    30_000,
  )
})

describe('Mark NSFW after the comment changed', () => {
  it('B11b: ContentChanged opens the label dialog on the edited comment and Confirm marks CID2 with a fresh key', async () => {
    apiMocks.labelCommunityContent.mockRejectedValueOnce(
      new XrpcError(409, 'ContentChanged', 'x'),
    )
    apiMocks.getCommunityState
      .mockResolvedValueOnce(communityState(false))
      .mockResolvedValue({ ...communityState(false), version: 9 })
    apiMocks.getComments.mockResolvedValue({
      post,
      comments: [{ comment: editedComment(markableViewer) }],
    })

    await tapMarkNsfw()
    const dialog = await dialogShowing(
      english('moderation.communityAction.label.errors.contentChanged'),
    )
    expect(dialog.textContent).toContain(EDITED_CONTENT)

    dialogButton(
      dialog,
      english('moderation.communityAction.label.confirm'),
    ).click()

    await expectToast(
      'success',
      english('moderation.communityAction.label.comment.applied'),
    )
    expect(apiMocks.labelCommunityContent.mock.calls).toEqual([
      [firstMarkInput],
      [
        {
          subject: commentUri,
          cid: 'bafycommenttwo',
          labelValue: 'nsfw',
          expectedVersion: 9,
          idempotencyKey: expect.any(String),
        },
      ],
    ])
    const [firstKey, secondKey] = apiMocks.labelCommunityContent.mock.calls.map(
      ([input]) => input.idempotencyKey,
    )
    expect(secondKey).not.toBe(firstKey)
  }, 30_000)

  it('B11b: when the re-read finds the comment deleted by its author, the dialog says so with no Confirm and sends nothing further', async () => {
    apiMocks.labelCommunityContent.mockRejectedValueOnce(
      new XrpcError(409, 'ContentChanged', 'x'),
    )
    apiMocks.getComments.mockResolvedValue({
      post,
      comments: [{ comment: deletedByAuthor({ communityModeration: [] }) }],
    })

    await tapMarkNsfw()
    const dialog = await dialogShowing(
      english('moderation.communityAction.label.errors.subjectRemoved'),
    )

    expect(
      findButton(dialog, english('moderation.communityAction.label.confirm')),
      'no Confirm button',
    ).toBeUndefined()
    expect(apiMocks.labelCommunityContent.mock.calls).toEqual([
      [firstMarkInput],
    ])
  }, 30_000)
})

describe('comment placeholders with retract-label', () => {
  it.each([
    {
      name: 'a community-removed comment',
      comment: () =>
        removedByCommunity({
          communityModeration: ['restore', 'retract-label'],
        }),
      removed: true,
    },
    {
      name: 'an author-deleted comment',
      comment: () =>
        deletedByAuthor({ communityModeration: ['retract-label'] }),
      removed: false,
    },
  ])(
    'B12: $name offers Remove NSFW label and no Mark NSFW, and Confirm retracts the placeholder',
    async ({ comment, removed }) => {
      apiMocks.getCommunityState.mockResolvedValue(communityState(removed))
      apiMocks.getComments.mockResolvedValue({
        post,
        comments: [{ comment: comment() }],
      })
      await mountComment(comment())

      const { menu, item } = await onlyMenuItem(REMOVE_NSFW_LABEL)
      expect(menuItemsLabelled(menu, english(MARK_NSFW))).toHaveLength(0)
      item.click()
      const dialog = await anyDialog()
      dialogButton(
        dialog,
        english('moderation.communityAction.retractLabel.confirm'),
      ).click()

      await vi.waitFor(() => {
        client.flushSync()
        expect(apiMocks.retractCommunityContentLabel.mock.calls).toEqual([
          [
            {
              subject: commentUri,
              labelValue: 'nsfw',
              expectedVersion: 7,
              idempotencyKey: expect.any(String),
            },
          ],
        ])
      }, wait)
    },
    30_000,
  )
})

describe('comment menu without label tokens', () => {
  // Absence guard: passes before the feature lands; it pins that the new
  // items appear only for the label and retract-label tokens.
  it.each([
    {
      name: 'remove and ban-author only',
      viewer: { communityModeration: ['remove', 'ban-author'] },
    },
    { name: 'no viewer tokens', viewer: undefined },
  ] satisfies { name: string; viewer: CommentView['viewer'] }[])(
    'B13: $name offers neither Mark NSFW nor Remove NSFW label',
    async ({ viewer }) => {
      await mountComment(liveComment(viewer))

      const menu = await openMenu()
      expect(menuItemsLabelled(menu, english(MARK_NSFW))).toHaveLength(0)
      expect(menuItemsLabelled(menu, REMOVE_NSFW_LABEL)).toHaveLength(0)
    },
    30_000,
  )
})
