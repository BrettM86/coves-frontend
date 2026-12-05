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
  getSubjectState: vi.fn<CovesClient['getSubjectState']>(),
  restoreContent: vi.fn<CovesClient['restoreContent']>(),
  getCommunityState: vi.fn<CovesClient['getCommunityState']>(),
  removeComment: vi.fn<CovesClient['removeComment']>(),
  restoreComment: vi.fn<CovesClient['restoreComment']>(),
  getComments: vi.fn<CovesClient['getComments']>(),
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
  slide: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

const communityDid = 'did:plc:community' as DID
const postUri =
  'at://did:plc:postauthor/social.coves.community.post/one' as AtUri
const commentUri =
  'at://did:plc:commentauthor/social.coves.community.comment/target' as AtUri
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
      content: 'A comment to moderate',
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-10-02T00:00:00Z',
    },
    ...(viewer ? { viewer } : {}),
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

const instanceSource = {
  authorityDid: 'did:plc:instance' as DID,
  scope: { kind: 'instance' as const },
}

function removedByAdmin(viewer?: CommentView['viewer']): CommentView {
  const removed = removedByCommunity(viewer)
  return {
    ...removed,
    moderation: { state: 'removed', sources: [instanceSource] },
  }
}

function removedByBoth(viewer?: CommentView['viewer']): CommentView {
  const removed = removedByCommunity(viewer)
  return {
    ...removed,
    moderation: {
      state: 'removed',
      sources: [instanceSource, ...(removed.moderation?.sources ?? [])],
    },
  }
}

// The admin subject state: removed by a local admin decision. After the
// admin restore the backend reports `clear` even while the community removal
// still hides the comment; only the re-read shows that removal.
const adminRemovedState: ModerationSubjectState = {
  subject: commentUri,
  version: 'removed-version',
  recordState: 'present',
  moderation: { state: 'removed' },
  localRemoval: { serviceDid: 'did:web:coves.test' as DID, actionId: 'a1' },
}
const stillCommunityRemovedState: ModerationSubjectState = {
  subject: commentUri,
  version: 'restored-version',
  recordState: 'present',
  moderation: { state: 'clear' },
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
  toast.mockReset()
  apiMocks.getActorRoles
    .mockReset()
    .mockResolvedValue({ actor: 'did:plc:moderator' as DID, roles: [] })
  apiMocks.getSubjectState.mockReset()
  apiMocks.restoreContent.mockReset()
  apiMocks.getCommunityState.mockReset()
  apiMocks.removeComment.mockReset()
  apiMocks.restoreComment.mockReset()
  apiMocks.getComments.mockReset()
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  modalsTarget = document.createElement('div')
  document.body.append(target, modalsTarget)
}, 30_000)

afterEach(async () => {
  await unmountAll()
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  modals.adminAction = { open: false, request: undefined }
  modals.communityAction = { open: false, request: undefined }
  // Also closes any slot the authority choice adds, so no dialog leaks on.
  for (const slot of Object.values(modals) as { open: boolean }[]) {
    slot.open = false
  }
  target.remove()
  modalsTarget.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function unmountAll(): Promise<void> {
  const components = mounted
  mounted = []
  for (const component of components) {
    await client.unmount(component, { outro: false })
  }
  target.replaceChildren()
  modalsTarget.replaceChildren()
}

async function mountComment(initialComment: CommentView): Promise<void> {
  await unmountAll()
  const Harness = (await import('./CommentList.test-harness.svelte')).default
  const ModerationModals = (
    await import('$lib/feature/moderation/ModerationModals.svelte')
  ).default
  mounted.push(
    client.mount(Harness, {
      target,
      props: { initialComments: [initialComment], postRef },
      intro: false,
    }),
    client.mount(ModerationModals, { target: modalsTarget, intro: false }),
  )
  client.flushSync()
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
  return await vi.waitFor(
    () => {
      client.flushSync()
      const menu = openMenuElement()
      if (!menu?.textContent?.includes('Report')) {
        throw new Error('Menu not open')
      }
      return menu
    },
    { timeout: 5_000, interval: 5 },
  )
}

interface MenuSection {
  heading: string | undefined
  buttons: HTMLButtonElement[]
}

/** Splits the opened menu into sections at each divider, in DOM order. */
function menuSections(menu: Element): MenuSection[] {
  const sections: MenuSection[] = [{ heading: undefined, buttons: [] }]
  for (const element of menu.querySelectorAll('button, hr')) {
    if (element.tagName === 'HR') {
      const label = element.parentElement?.firstElementChild
      sections.push({
        heading: label === element ? undefined : label?.textContent?.trim(),
        buttons: [],
      })
      continue
    }
    sections.at(-1)?.buttons.push(element as HTMLButtonElement)
  }
  return sections
}

function communityEntry(
  menu: Element,
  label: 'Remove' | 'Restore',
): HTMLButtonElement {
  const entry = menuSections(menu)
    .find((section) => section.heading === 'Community moderator actions')
    ?.buttons.find((button) => button.textContent?.trim() === label)
  expect(
    entry,
    `Expected a ${label} entry in the Community moderator actions section`,
  ).toBeDefined()
  return entry as HTMLButtonElement
}

async function openDialog(title: string): Promise<HTMLElement> {
  return await vi.waitFor(
    () => {
      client.flushSync()
      const dialog = [
        ...document.querySelectorAll<HTMLElement>('[role="dialog"]'),
      ].find((element) => element.textContent?.includes(title))
      if (!dialog) throw new Error(`Missing dialog ${title}`)
      return dialog
    },
    { timeout: 5_000, interval: 5 },
  )
}

function dialogButton(dialog: HTMLElement, text: string): HTMLButtonElement {
  const found = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === text,
  )
  expect(found, `Expected a ${text} button in the dialog`).toBeDefined()
  return found as HTMLButtonElement
}

function chooseCode(dialog: HTMLElement, label: string): void {
  const radio = [
    ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ].find((input) =>
    [...(input.labels ?? [])].some(
      (element) => element.textContent?.trim() === label,
    ),
  )
  expect(radio, `Expected a reason radio labelled ${label}`).toBeDefined()
  radio?.click()
  client.flushSync()
}

async function confirmCommunityRemove(): Promise<void> {
  const menu = await openMenu()
  communityEntry(menu, 'Remove').click()
  const dialog = await openDialog('Remove from community')
  chooseCode(dialog, 'Off topic')
  dialogButton(dialog, 'Remove').click()
}

async function confirmCommunityRestore(): Promise<void> {
  const menu = await openMenu()
  communityEntry(menu, 'Restore').click()
  const dialog = await openDialog('Restore to community')
  dialogButton(dialog, 'Restore').click()
}

function buttonsLabelled(scope: ParentNode, name: string): HTMLButtonElement[] {
  return [...scope.querySelectorAll<HTMLButtonElement>('button')].filter(
    (button) =>
      button.getAttribute('aria-label') === name ||
      button.textContent?.trim() === name ||
      button.querySelector('.sr-only')?.textContent?.trim() === name,
  )
}

function hasCommunitySection(menu: Element): boolean {
  return menuSections(menu).some(
    (section) => section.heading === 'Community moderator actions',
  )
}

function textOf(element: Element | null | undefined): string {
  return element?.textContent?.trim() ?? ''
}

function accessibleName(element: HTMLElement): string {
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy) {
    return labelledBy
      .split(/\s+/)
      .map((id) => textOf(document.getElementById(id)))
      .join(' ')
  }
  if (element.hasAttribute('aria-label')) {
    return element.getAttribute('aria-label') ?? ''
  }
  if (element.tagName === 'FIELDSET') {
    return textOf(element.querySelector(':scope > legend'))
  }
  return ''
}

function menuItemsLabelled(menu: Element, label: string): HTMLButtonElement[] {
  return menuSections(menu).flatMap((section) =>
    section.buttons.filter((button) => button.textContent?.trim() === label),
  )
}

async function choiceDialog(): Promise<HTMLElement> {
  return await vi.waitFor(
    () => {
      client.flushSync()
      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
      if (!dialog) throw new Error('Missing dialog')
      return dialog
    },
    { timeout: 5_000, interval: 5 },
  )
}

function authorityRadios(dialog: HTMLElement): HTMLInputElement[] {
  const group = [
    ...dialog.querySelectorAll<HTMLElement>('[role="radiogroup"], fieldset'),
  ].find((element) => accessibleName(element) === 'Act as')
  expect(group, 'Expected a radio group named Act as').toBeDefined()
  return [
    ...(group?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? []),
  ]
}

function radioLabel(radio: HTMLInputElement): string {
  return [...(radio.labels ?? [])].map((label) => textOf(label)).join('')
}

/** Opens the single Restore item and confirms it acting as `authority`. */
async function confirmChoiceRestore(
  authority: 'Community' | 'Coves admin',
): Promise<void> {
  const menu = await openMenu()
  const items = menuItemsLabelled(menu, 'Restore')
  expect(items, 'exactly one Restore item').toHaveLength(1)
  items[0]?.click()
  const dialog = await choiceDialog()
  // Wait for the default to settle before switching.
  await vi.waitFor(
    () => {
      client.flushSync()
      expect(authorityRadios(dialog).some((radio) => radio.checked)).toBe(true)
    },
    { timeout: 5_000, interval: 5 },
  )
  const radio = authorityRadios(dialog).find(
    (input) => radioLabel(input) === authority,
  )
  expect(radio, `Expected an Act as option labelled ${authority}`).toBeDefined()
  radio?.click()
  client.flushSync()
  if (authority === 'Coves admin') {
    const reason = [
      ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ].find((input) => input.value === 'social.coves.moderation.defs#reasonSpam')
    expect(reason, 'Expected the Spam admin reason').toBeDefined()
    reason?.click()
    client.flushSync()
  }
  dialogButton(dialog, 'Restore').click()
}

async function settledToast(content: string): Promise<void> {
  await vi.waitFor(
    () => {
      client.flushSync()
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ content }))
    },
    { timeout: 5_000, interval: 5 },
  )
}

describe('community moderation in place', () => {
  it('B15: removing through the community modal shows the re-read moderator placeholder in place', async () => {
    apiMocks.getCommunityState.mockResolvedValue(communityState(false))
    apiMocks.removeComment.mockResolvedValue({
      uri: commentUri,
      version: 8,
      actionId: 'action-1',
      alreadyApplied: false,
    })
    apiMocks.getComments.mockResolvedValue({
      post,
      comments: [
        { comment: removedByCommunity({ communityModeration: ['restore'] }) },
      ],
    })
    await mountComment(liveComment({ communityModeration: ['remove'] }))
    expect(target.textContent).toContain('A comment to moderate')

    await confirmCommunityRemove()

    await settledToast('Comment removed from the community.')
    expect(target.textContent).toContain('[Removed by community moderator]')
    expect(target.textContent).not.toContain('A comment to moderate')
  }, 30_000)

  it('B16: restoring through the community modal shows the re-read live comment in place', async () => {
    apiMocks.getCommunityState.mockResolvedValue(communityState(true))
    apiMocks.restoreComment.mockResolvedValue({
      uri: commentUri,
      version: 8,
      actionId: 'action-2',
      alreadyApplied: false,
    })
    apiMocks.getComments.mockResolvedValue({
      post,
      comments: [{ comment: liveComment({ communityModeration: ['remove'] }) }],
    })
    await mountComment(removedByCommunity({ communityModeration: ['restore'] }))
    expect(target.textContent).toContain('[Removed by community moderator]')

    await confirmCommunityRestore()

    await settledToast('Comment restored to the community.')
    expect(target.textContent).toContain('A comment to moderate')
    expect(target.textContent).not.toContain('[Removed by community moderator]')
  }, 30_000)

  it('B17: a removal whose re-read fails shows a local removed placeholder without body or community entries', async () => {
    apiMocks.getCommunityState.mockResolvedValue(communityState(false))
    apiMocks.removeComment.mockResolvedValue({
      uri: commentUri,
      version: 8,
      alreadyApplied: false,
    })
    apiMocks.getComments.mockRejectedValue(new TypeError('network down'))
    await mountComment(liveComment({ communityModeration: ['remove'] }))

    await confirmCommunityRemove()

    await settledToast('Comment removed, but the view could not refresh.')
    expect(target.textContent).not.toContain('A comment to moderate')
    expect(
      ['[Removed by community moderator]', '[Removed]'].some((placeholder) =>
        target.textContent?.includes(placeholder),
      ),
      'Expected a removed placeholder',
    ).toBe(true)
    expect(buttonsLabelled(target, 'Reply')).toEqual([])
    const menu = await openMenu()
    expect(hasCommunitySection(menu)).toBe(false)
  }, 30_000)

  it('B17: a restore whose re-read fails shows the reload line in place', async () => {
    apiMocks.getCommunityState.mockResolvedValue(communityState(true))
    apiMocks.restoreComment.mockResolvedValue({
      uri: commentUri,
      version: 8,
      alreadyApplied: false,
    })
    apiMocks.getComments.mockRejectedValue(new TypeError('network down'))
    await mountComment(removedByCommunity({ communityModeration: ['restore'] }))

    await confirmCommunityRestore()

    await settledToast('Comment restored, but the view could not refresh.')
    expect(target.textContent).toContain('Restored. Reload to see it.')
    expect(target.textContent).not.toContain('[Removed by community moderator]')
  }, 30_000)
})

describe('a comment removed by both authorities', () => {
  it.each([
    {
      name: 'a community restore leaves the admin removal',
      authority: 'Community' as const,
      reread: () => removedByAdmin({ moderation: ['restore'] }),
      placeholder: '[Removed by server admin]',
      warning:
        'Restored to the community, but it is still removed by a Coves admin.',
      remainingHeading: 'Server admin actions',
    },
    {
      name: 'an admin restore leaves the community removal',
      authority: 'Coves admin' as const,
      reread: () => removedByCommunity({ communityModeration: ['restore'] }),
      placeholder: '[Removed by community moderator]',
      warning: 'Restored, but it is still removed by the community.',
      remainingHeading: 'Community moderator actions',
    },
  ])(
    'B7: $name keeps the re-read placeholder and warns',
    async ({ authority, reread, placeholder, warning, remainingHeading }) => {
      apiMocks.getCommunityState.mockResolvedValue(communityState(true))
      apiMocks.restoreComment.mockResolvedValue({
        uri: commentUri,
        version: 8,
        actionId: 'action-2',
        alreadyApplied: false,
      })
      apiMocks.getSubjectState.mockResolvedValue({ state: adminRemovedState })
      apiMocks.restoreContent.mockResolvedValue({
        outcome: 'applied',
        state: stillCommunityRemovedState,
      })
      apiMocks.getComments.mockResolvedValue({
        post,
        comments: [{ comment: reread() }],
      })
      await mountComment(
        removedByBoth({
          moderation: ['restore'],
          communityModeration: ['restore'],
        }),
      )
      expect(target.textContent).toContain('[Removed by server admin]')

      await confirmChoiceRestore(authority)

      await settledToast(warning)
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ content: warning, type: 'warning' }),
      )
      expect(target.textContent).toContain(placeholder)
      expect(target.textContent).not.toContain('A comment to moderate')
      expect(target.textContent).not.toContain('Restored. Reload to see it.')

      const menu = await openMenu()
      const items = menuItemsLabelled(menu, 'Restore')
      expect(items, 'exactly one Restore item').toHaveLength(1)
      const remaining = menuSections(menu).find((section) =>
        section.buttons.some((button) => items.includes(button)),
      )
      expect(remaining?.heading).toBe(remainingHeading)
    },
    30_000,
  )

  it('an admin restore re-reads until the community removal it also retracts catches up', async () => {
    apiMocks.getCommunityState.mockResolvedValue(communityState(true))
    apiMocks.getSubjectState.mockResolvedValue({ state: adminRemovedState })
    apiMocks.restoreContent.mockResolvedValue({
      outcome: 'applied',
      state: stillCommunityRemovedState,
    })
    // The first re-read lands before the community record is retracted.
    apiMocks.getComments
      .mockResolvedValueOnce({
        post,
        comments: [
          { comment: removedByCommunity({ communityModeration: ['restore'] }) },
        ],
      })
      .mockResolvedValue({
        post,
        comments: [
          {
            comment: liveComment({
              moderation: ['remove'],
              communityModeration: ['remove'],
            }),
          },
        ],
      })
    await mountComment(
      removedByBoth({
        moderation: ['restore'],
        communityModeration: ['restore'],
      }),
    )

    await confirmChoiceRestore('Coves admin')

    await settledToast('Comment restored.')
    expect(toast).not.toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining('still removed by'),
      }),
    )
    expect(target.textContent).toContain('A comment to moderate')
    expect(target.textContent).not.toContain('[Removed by community moderator]')
    const menu = await openMenu()
    expect(menuItemsLabelled(menu, 'Restore')).toEqual([])
  }, 30_000)
})

describe('a restore through the choice whose re-read shows an author deletion', () => {
  it.each([
    { authority: 'Community' as const },
    { authority: 'Coves admin' as const },
  ])(
    'B7: the $authority restore warns that the comment is still unavailable, naming no authority',
    async ({ authority }) => {
      apiMocks.getCommunityState.mockResolvedValue(communityState(true))
      apiMocks.restoreComment.mockResolvedValue({
        uri: commentUri,
        version: 8,
        actionId: 'action-2',
        alreadyApplied: false,
      })
      apiMocks.getSubjectState.mockResolvedValue({ state: adminRemovedState })
      apiMocks.restoreContent.mockResolvedValue({
        outcome: 'applied',
        state: {
          ...stillCommunityRemovedState,
          recordState: 'deleted',
        },
      })
      apiMocks.getComments.mockResolvedValue({
        post,
        // Both removals still list their restore; the record itself is gone.
        comments: [
          {
            comment: deletedByAuthor({
              moderation: ['restore'],
              communityModeration: ['restore'],
            }),
          },
        ],
      })
      await mountComment(
        removedByBoth({
          moderation: ['restore'],
          communityModeration: ['restore'],
        }),
      )

      await confirmChoiceRestore(authority)

      const warning = 'Restored, but the comment is still unavailable.'
      await settledToast(warning)
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ content: warning, type: 'warning' }),
      )
      expect(toast).not.toHaveBeenCalledWith(
        expect.objectContaining({
          content: expect.stringContaining('still removed by'),
        }),
      )
    },
    30_000,
  )
})
