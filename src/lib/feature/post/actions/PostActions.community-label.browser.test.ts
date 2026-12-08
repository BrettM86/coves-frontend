// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  CID,
  ModerationSubjectState,
  PostView,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import { XrpcError } from '$lib/api/coves/xrpc'
import en from '$lib/app/state/i18n/en.json'
import {
  anyDialog,
  checkedAuthority,
  dialogButton,
  livePost,
  menuItemsLabelled,
  openMenu,
  postState,
  postUri,
  sectionHeadingOf,
} from '../community-moderation.test-helpers'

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
  getPost: vi.fn<CovesClient['getPost']>(),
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

const markedViewer: PostView['viewer'] = {
  saved: false,
  communityModeration: ['remove', 'ban-author', 'retract-label'],
}
const instanceLabelState: ModerationSubjectState = {
  subject: postUri,
  version: 'v1',
  recordState: 'present',
  currentSubject: {
    uri: postUri,
    cid: 'bafypostone' as CID,
  },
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
const moderatorRole = {
  community: 'did:plc:community' as DID,
  role: 'moderator',
  createdAt: '2026-11-01T00:00:00.000Z',
} as const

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
  apiMocks.getCommunityState.mockResolvedValue(postState('active'))
  apiMocks.labelCommunityContent.mockResolvedValue({
    uri: postUri,
    version: 5,
    actionId: 'action-1',
    alreadyApplied: false,
  })
  apiMocks.retractCommunityContentLabel.mockResolvedValue({
    uri: postUri,
    version: 6,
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
  apiMocks.getPost.mockResolvedValue(livePost('A post', markedViewer))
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
  const { unavailablePosts } = await import('../unavailable-posts.svelte')
  unavailablePosts.clear()
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  // Closes every slot, including any the authority choice adds.
  for (const slot of Object.values(modals) as { open: boolean }[]) {
    slot.open = false
  }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// The English string for a key, read at test time; a missing key fails here.
function english(key: string): string {
  const value = key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        typeof node === 'object' && node !== null
          ? Reflect.get(node, part)
          : undefined,
      en,
    )
  expect(value, `Missing English translation for ${key}`).toEqual(
    expect.any(String),
  )
  return String(value)
}

/** Mounts a one-post feed card and the real moderation modals. */
async function mountFeedCard(
  post: PostView,
): Promise<{ currentPosts(): PostView[] }> {
  const Harness = (await import('../feed/PostFeed.test-harness.svelte')).default
  const ModerationModals = (
    await import('$lib/feature/moderation/ModerationModals.svelte')
  ).default
  const harness = client.mount(Harness, {
    target,
    props: { initialPosts: [{ post }] },
    intro: false,
  })
  mounted.push(
    harness,
    client.mount(ModerationModals, { target: modalsTarget, intro: false }),
  )
  client.flushSync()
  return harness as typeof harness & { currentPosts(): PostView[] }
}

/** The single menu item labelled `label`, failing when there is not exactly one. */
async function onlyMenuItem(
  label: string,
): Promise<{ menu: Element; item: HTMLButtonElement }> {
  const menu = await openMenu(target)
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

describe('community-only Mark NSFW from the post menu', () => {
  it.each([
    {
      alreadyApplied: false,
      toastKey: 'moderation.communityAction.label.post.applied',
    },
    {
      alreadyApplied: true,
      toastKey: 'moderation.communityAction.label.post.alreadyApplied',
    },
  ])(
    'B3: one tap sends labelCommunityContent without a dialog, re-reads the post and toasts $toastKey',
    async ({ alreadyApplied, toastKey }) => {
      // The dialog loads lazily, so its DOM can lag an open request; the
      // modal state shows whether one was opened.
      const { modals } =
        await import('$lib/feature/moderation/moderation.svelte')
      let dialogOpenWhileSending: boolean | undefined
      apiMocks.labelCommunityContent.mockImplementation(async () => {
        dialogOpenWhileSending = modals.communityAction.open
        return {
          uri: postUri,
          version: alreadyApplied ? 4 : 5,
          alreadyApplied,
        }
      })
      await mountFeedCard(
        livePost('A post', {
          saved: false,
          moderation: [],
          communityModeration: ['remove', 'restore', 'ban-author', 'label'],
        }),
      )

      const { menu, item } = await onlyMenuItem(
        english('moderation.adminAction.label.menu'),
      )
      expect(sectionHeadingOf(menu, item)).toBe(
        english('moderation.menuSection.community'),
      )
      item.click()

      await expectToast('success', english(toastKey))
      expect(apiMocks.getCommunityState).toHaveBeenCalledWith({
        subject: postUri,
      })
      expect(apiMocks.labelCommunityContent.mock.calls).toEqual([
        [
          {
            subject: postUri,
            cid: 'bafypostone',
            labelValue: 'nsfw',
            expectedVersion: 4,
            idempotencyKey: expect.any(String),
          },
        ],
      ])
      expect(apiMocks.getPost).toHaveBeenCalledWith(postUri)
      expect(
        dialogOpenWhileSending,
        'no dialog opened while the mark is sent',
      ).toBe(false)
      client.flushSync()
      expect(
        modals.communityAction.open,
        'no dialog open after the mark settles',
      ).toBe(false)
      expect(
        document.querySelectorAll('[role="dialog"]'),
        'no dialog after the mark settles',
      ).toHaveLength(0)
    },
    30_000,
  )
})

describe('community-only Remove NSFW label from the post menu', () => {
  it('B4: the Community item opens the retract-label dialog and Confirm sends retractCommunityContentLabel without a cid', async () => {
    await mountFeedCard(
      livePost('A post', {
        saved: false,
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
    expect(dialog.getAttribute('aria-label')).toBe(
      english('moderation.communityAction.retractLabel.title'),
    )
    dialogButton(
      dialog,
      english('moderation.communityAction.retractLabel.confirm'),
    ).click()

    await expectToast(
      'success',
      english('moderation.communityAction.retractLabel.post.applied'),
    )
    expect(apiMocks.retractCommunityContentLabel.mock.calls).toEqual([
      [
        {
          subject: postUri,
          labelValue: 'nsfw',
          expectedVersion: 4,
          idempotencyKey: expect.any(String),
        },
      ],
    ])
  }, 30_000)
})

describe('Mark NSFW and Remove NSFW label for an admin who also moderates', () => {
  const markCommunity = {
    procedure: 'labelCommunityContent',
    input: {
      subject: postUri,
      cid: 'bafypostone',
      labelValue: 'nsfw',
      expectedVersion: 4,
      idempotencyKey: expect.any(String),
    },
  } as const
  const markInstance = {
    procedure: 'labelContent',
    input: {
      subject: { uri: postUri, cid: 'bafypostone' },
      labelValue: 'nsfw',
      expectedVersion: 'v1',
      idempotencyKey: expect.any(String),
    },
  } as const
  const retractCommunity = {
    procedure: 'retractCommunityContentLabel',
    input: {
      subject: postUri,
      labelValue: 'nsfw',
      expectedVersion: 4,
      idempotencyKey: expect.any(String),
    },
  } as const
  const retractInstance = {
    procedure: 'retractContentLabel',
    input: {
      actionId: 'l1',
      expectedVersion: 'v4',
      idempotencyKey: expect.any(String),
      reviewedSubject: { uri: postUri, cid: 'bafypostone' },
    },
  } as const
  const markItem = 'moderation.adminAction.label.menu'

  it.each([
    {
      name: 'mark with a community role',
      token: 'label',
      menuKey: markItem,
      roles: [moderatorRole],
      authority: 'Community',
      confirmKey: 'moderation.communityAction.label.confirm',
      sent: markCommunity,
      unsent: 'labelContent',
    },
    {
      name: 'mark without a community role',
      token: 'label',
      menuKey: markItem,
      roles: [],
      authority: 'Coves admin',
      confirmKey: 'moderation.adminAction.label.confirm',
      sent: markInstance,
      unsent: 'labelCommunityContent',
    },
    {
      name: 'retract with a community role',
      token: 'retract-label',
      menuKey: undefined,
      roles: [moderatorRole],
      authority: 'Community',
      confirmKey: 'moderation.communityAction.retractLabel.confirm',
      sent: retractCommunity,
      unsent: 'retractContentLabel',
    },
    {
      name: 'retract without a community role',
      token: 'retract-label',
      menuKey: undefined,
      roles: [],
      authority: 'Coves admin',
      confirmKey: 'moderation.adminAction.retract.confirm',
      sent: retractInstance,
      unsent: 'retractCommunityContentLabel',
    },
  ] as const)(
    'B5: $name shows one item in the Moderation section, defaults to $authority and Confirm sends $sent.procedure',
    async ({ token, menuKey, roles, authority, confirmKey, sent, unsent }) => {
      apiMocks.getActorRoles.mockResolvedValue({
        actor: 'did:plc:moderator' as DID,
        roles: [...roles],
      })
      apiMocks.getSubjectState.mockResolvedValue({
        state: token === 'label' ? instanceLabelState : instanceRetractState,
      })
      await mountFeedCard(
        livePost('A post', {
          saved: false,
          moderation: [token],
          communityModeration: ['remove', 'ban-author', token],
        }),
      )

      const { menu, item } = await onlyMenuItem(
        menuKey ? english(menuKey) : REMOVE_NSFW_LABEL,
      )
      expect(sectionHeadingOf(menu, item)).toBe(
        english('moderation.menuSection.moderation'),
      )
      item.click()
      const dialog = await anyDialog()
      await vi.waitFor(() => {
        client.flushSync()
        expect(checkedAuthority(dialog)).toBe(authority)
      }, wait)
      dialogButton(dialog, english(confirmKey)).click()

      await vi.waitFor(() => {
        client.flushSync()
        expect(apiMocks[sent.procedure].mock.calls).toEqual([[sent.input]])
      }, wait)
      expect(apiMocks[unsent]).not.toHaveBeenCalled()
    },
    30_000,
  )
})

const markableViewer: PostView['viewer'] = {
  saved: false,
  moderation: [],
  communityModeration: ['remove', 'restore', 'ban-author', 'label'],
}
const MARK_NSFW = 'moderation.adminAction.label.menu'
const EDITED_TITLE = 'Edited title after the change'
const EDITED_BODY = 'Edited body after the change'

/** The post at CID2 after its author edited the title and body. */
function editedPost(): PostView {
  const post = livePost(EDITED_TITLE, markableViewer)
  return {
    ...post,
    cid: 'bafyposttwo' as CID,
    record: {
      $type: 'social.coves.community.post',
      author: 'did:plc:author' as DID,
      community: 'did:plc:community' as DID,
      title: EDITED_TITLE,
      content: EDITED_BODY,
      createdAt: '2026-10-01T00:00:00Z',
    },
  }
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

/** Mounts a markable post, taps Community "Mark NSFW" and returns the harness. */
async function tapMarkNsfw(
  post: PostView = livePost('A post', markableViewer),
): Promise<{ currentPosts(): PostView[] }> {
  const harness = await mountFeedCard(post)
  const { menu, item } = await onlyMenuItem(english(MARK_NSFW))
  expect(sectionHeadingOf(menu, item)).toBe(
    english('moderation.menuSection.community'),
  )
  item.click()
  return harness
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

const firstMarkInput = {
  subject: postUri,
  cid: 'bafypostone',
  labelValue: 'nsfw',
  expectedVersion: 4,
  idempotencyKey: expect.any(String),
}

describe('Mark NSFW after the post changed', () => {
  it('B6: ContentChanged opens the label dialog on the edited post and Confirm marks CID2 with a fresh key', async () => {
    apiMocks.labelCommunityContent.mockRejectedValueOnce(
      new XrpcError(409, 'ContentChanged', 'x'),
    )
    apiMocks.getCommunityState
      .mockResolvedValueOnce(postState('active'))
      .mockResolvedValue({ ...postState('active'), version: 7 })
    apiMocks.getPost.mockResolvedValue(editedPost())

    const harness = await tapMarkNsfw()
    const dialog = await dialogShowing(
      english('moderation.communityAction.label.errors.contentChanged'),
    )
    expect(dialog.textContent).toContain(EDITED_TITLE)
    expect(dialog.textContent).toContain(EDITED_BODY)
    await vi.waitFor(() => {
      client.flushSync()
      expect(harness.currentPosts()[0]?.cid).toBe('bafyposttwo')
    }, wait)

    dialogButton(
      dialog,
      english('moderation.communityAction.label.confirm'),
    ).click()

    await expectToast(
      'success',
      english('moderation.communityAction.label.post.applied'),
    )
    expect(apiMocks.labelCommunityContent.mock.calls).toEqual([
      [firstMarkInput],
      [
        {
          subject: postUri,
          cid: 'bafyposttwo',
          labelValue: 'nsfw',
          expectedVersion: 7,
          idempotencyKey: expect.any(String),
        },
      ],
    ])
    const [firstKey, secondKey] = apiMocks.labelCommunityContent.mock.calls.map(
      ([input]) => input.idempotencyKey,
    )
    expect(secondKey).not.toBe(firstKey)
  }, 30_000)

  it.each([
    {
      name: 'the re-read fails',
      reread: () =>
        apiMocks.getPost.mockRejectedValue(
          new XrpcError(503, 'ServiceUnavailable', 'x'),
        ),
      messageKey:
        'moderation.communityAction.label.errors.contentChangedRefreshFailed',
    },
    {
      name: 'the re-read finds the post removed',
      reread: () =>
        apiMocks.getPost.mockResolvedValue({
          $type: 'social.coves.community.post.defs#removedPost',
          uri: postUri,
          removed: true,
        } as unknown as PostView),
      messageKey: 'moderation.communityAction.label.errors.subjectRemoved',
    },
  ])(
    'B7: when $name the label dialog shows $messageKey with no Confirm and sends nothing further',
    async ({ reread, messageKey }) => {
      apiMocks.labelCommunityContent.mockRejectedValueOnce(
        new XrpcError(409, 'ContentChanged', 'x'),
      )
      reread()

      await tapMarkNsfw()
      const dialog = await dialogShowing(english(messageKey))

      expect(
        findButton(dialog, english('moderation.communityAction.label.confirm')),
        'no Confirm button',
      ).toBeUndefined()
      expect(apiMocks.labelCommunityContent.mock.calls).toEqual([
        [firstMarkInput],
      ])
    },
    30_000,
  )
})

describe('Mark NSFW refusals open the label dialog', () => {
  it.each([
    {
      errorName: 'SubjectRemoved',
      error: new XrpcError(409, 'SubjectRemoved', 'x'),
      messageKey: 'moderation.communityAction.label.errors.subjectRemoved',
      terminal: true,
      notShownKey: undefined,
    },
    {
      errorName: 'RateLimitExceeded',
      error: new XrpcError(429, 'RateLimitExceeded', 'x'),
      messageKey: 'moderation.communityAction.label.errors.rateLimited',
      terminal: false,
      notShownKey: 'moderation.communityAction.errors.rateLimited',
    },
    {
      errorName: 'UnsupportedLabel',
      error: new XrpcError(400, 'UnsupportedLabel', 'x'),
      messageKey: 'moderation.adminAction.errors.actionFailed',
      terminal: false,
      notShownKey: undefined,
    },
    {
      errorName: 'PostNotFound',
      error: new XrpcError(404, 'PostNotFound', 'x'),
      messageKey: 'moderation.communityAction.errors.subjectGone.post',
      terminal: false,
      notShownKey: undefined,
    },
  ])(
    'B8: $errorName shows $messageKey in the label dialog',
    async ({ error, messageKey, terminal, notShownKey }) => {
      apiMocks.labelCommunityContent.mockRejectedValueOnce(error)

      await tapMarkNsfw()
      const dialog = await dialogShowing(english(messageKey))

      if (notShownKey) {
        expect(dialog.textContent).not.toContain(english(notShownKey))
      }
      if (terminal) {
        expect(
          findButton(dialog, english('moderation.adminAction.retry')),
          'no Retry button',
        ).toBeUndefined()
        expect(
          findButton(
            dialog,
            english('moderation.communityAction.label.confirm'),
          ),
          'no Confirm button',
        ).toBeUndefined()
      }
    },
    30_000,
  )

  it('B8b: a temporary failure opens the dialog and Retry resends the identical input', async () => {
    apiMocks.labelCommunityContent.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'try later'),
    )

    await tapMarkNsfw()
    const dialog = await dialogShowing(
      english('moderation.adminAction.errors.temporary'),
    )
    dialogButton(dialog, english('moderation.adminAction.retry')).click()

    await expectToast(
      'success',
      english('moderation.communityAction.label.post.applied'),
    )
    const calls = apiMocks.labelCommunityContent.mock.calls
    expect(calls).toHaveLength(2)
    expect(calls[0]).toEqual([firstMarkInput])
    expect(calls[1]).toEqual(calls[0])
  }, 30_000)
})

describe('Mark NSFW settled outcomes', () => {
  it.each([
    {
      outcome: 'Applied',
      alreadyApplied: false,
      refreshFails: false,
      toastType: 'success',
      toastKey: 'moderation.communityAction.label.post.applied',
    },
    {
      outcome: 'AlreadyApplied',
      alreadyApplied: true,
      refreshFails: false,
      toastType: 'success',
      toastKey: 'moderation.communityAction.label.post.alreadyApplied',
    },
    {
      outcome: 'AppliedRefreshFailed',
      alreadyApplied: false,
      refreshFails: true,
      toastType: 'warning',
      toastKey: 'moderation.communityAction.label.post.refreshFailed',
    },
  ])(
    'B8c: a mark that settles $outcome clears cached feeds and toasts $toastKey',
    async ({ alreadyApplied, refreshFails, toastType, toastKey }) => {
      const { feeds } = await import('$lib/feature/feeds/feed.svelte')
      feeds.set('/c/[handle=handle]/post/[owner=actor]/[rkey]', {} as never)
      apiMocks.labelCommunityContent.mockResolvedValue({
        uri: postUri,
        version: alreadyApplied ? 4 : 5,
        alreadyApplied,
      })
      if (refreshFails) {
        apiMocks.getPost.mockRejectedValue(new TypeError('network down'))
      }

      const harness = await tapMarkNsfw()

      await expectToast(toastType, english(toastKey))
      expect(apiMocks.labelCommunityContent.mock.calls).toEqual([
        [firstMarkInput],
      ])
      expect(feeds.size).toBe(0)
      if (refreshFails) {
        // Until a re-read, neither authority's tokens are known to apply, so
        // the menu no longer offers Mark NSFW for the marked post.
        client.flushSync()
        expect(harness.currentPosts()[0]).toMatchObject({
          uri: postUri,
          cid: 'bafypostone',
          viewer: { saved: false, moderation: [], communityModeration: [] },
        })
      }
    },
    30_000,
  )

  it('B8d: a mark whose final re-read fails after ContentChanged keeps the edited post without tokens', async () => {
    apiMocks.labelCommunityContent.mockRejectedValueOnce(
      new XrpcError(409, 'ContentChanged', 'x'),
    )
    apiMocks.getCommunityState
      .mockResolvedValueOnce(postState('active'))
      .mockResolvedValue({ ...postState('active'), version: 7 })
    apiMocks.getPost
      .mockResolvedValueOnce(editedPost())
      .mockRejectedValue(new TypeError('network down'))

    const harness = await tapMarkNsfw()
    const dialog = await dialogShowing(EDITED_TITLE)
    dialogButton(
      dialog,
      english('moderation.communityAction.label.confirm'),
    ).click()

    await expectToast(
      'warning',
      english('moderation.communityAction.label.post.refreshFailed'),
    )
    client.flushSync()
    expect(harness.currentPosts()[0]).toMatchObject({
      uri: postUri,
      cid: 'bafyposttwo',
      record: { title: EDITED_TITLE, content: EDITED_BODY },
      viewer: { saved: false, moderation: [], communityModeration: [] },
    })
  }, 30_000)
})

describe('post menu without label tokens', () => {
  it.each([
    {
      name: 'remove and ban-author only',
      communityModeration: ['remove', 'ban-author'] as const,
    },
    { name: 'no community tokens', communityModeration: undefined },
  ])(
    'B9: $name offers neither Mark NSFW nor Remove NSFW label',
    async ({ communityModeration }) => {
      await mountFeedCard(
        livePost('A post', {
          saved: false,
          moderation: [],
          ...(communityModeration
            ? { communityModeration: [...communityModeration] }
            : {}),
        }),
      )

      const menu = await openMenu(target)
      expect(menuItemsLabelled(menu, english(MARK_NSFW))).toHaveLength(0)
      expect(menuItemsLabelled(menu, REMOVE_NSFW_LABEL)).toHaveLength(0)
    },
    30_000,
  )
})
