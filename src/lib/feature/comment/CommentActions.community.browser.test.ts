// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  CommentView,
  CommunityModerationActionToken,
  CommunityModerationState,
  PostView,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { PostLinkRef } from '$lib/feature/post'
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

async function mountComment(
  initialComment: CommentView,
  linkedPost?: PostLinkRef,
): Promise<void> {
  await unmountAll()
  const Harness = (await import('./CommentActions.test-harness.svelte')).default
  const ModerationModals = (
    await import('$lib/feature/moderation/ModerationModals.svelte')
  ).default
  mounted.push(
    client.mount(Harness, {
      target,
      props: { initialComment, post: linkedPost },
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

function sectionLabels(menu: Element, heading: string): string[] | undefined {
  return menuSections(menu)
    .find((section) => section.heading === heading)
    ?.buttons.map((button) => button.textContent?.trim() ?? '')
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

function menuItemsLabelled(menu: Element, label: string): HTMLButtonElement[] {
  return menuSections(menu).flatMap((section) =>
    section.buttons.filter((button) => button.textContent?.trim() === label),
  )
}

function sectionHeadingOf(
  menu: Element,
  button: HTMLButtonElement,
): string | undefined {
  return menuSections(menu).find((section) => section.buttons.includes(button))
    ?.heading
}

async function anyDialog(): Promise<HTMLElement> {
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

/** The dialog's "Act as" authority group, if it offers one. */
function actAsGroup(dialog: HTMLElement): HTMLElement | undefined {
  return [
    ...dialog.querySelectorAll<HTMLElement>('[role="radiogroup"], fieldset'),
  ].find((element) => accessibleName(element) === 'Act as')
}

function checkedAuthority(dialog: HTMLElement): string | undefined {
  const checked = [
    ...(actAsGroup(dialog)?.querySelectorAll<HTMLInputElement>(
      'input[type="radio"]',
    ) ?? []),
  ].find((radio) => radio.checked)
  return checked
    ? [...(checked.labels ?? [])].map((label) => textOf(label)).join('')
    : undefined
}

async function confirmCommunityRemove(): Promise<void> {
  const menu = await openMenu()
  communityEntry(menu, 'Remove').click()
  const dialog = await openDialog('Remove from community')
  chooseCode(dialog, 'Spam')
  dialogButton(dialog, 'Remove').click()
}

async function confirmCommunityRestore(): Promise<void> {
  const menu = await openMenu()
  communityEntry(menu, 'Restore').click()
  const dialog = await openDialog('Restore to community')
  dialogButton(dialog, 'Restore').click()
}

describe('community moderator menu entries', () => {
  it('B14: offers community Remove only for the remove token', async () => {
    const withoutRemove: (CommunityModerationActionToken[] | undefined)[] = [
      undefined,
      [],
    ]
    for (const communityModeration of withoutRemove) {
      await mountComment(
        liveComment(
          communityModeration === undefined
            ? undefined
            : { communityModeration },
        ),
      )
      const menu = await openMenu()
      expect(
        sectionLabels(menu, 'Community moderator actions'),
        `no community section for ${JSON.stringify(communityModeration)}`,
      ).toBeUndefined()
    }

    await mountComment(liveComment({ communityModeration: ['remove'] }))
    const menu = await openMenu()
    expect(sectionLabels(menu, 'Community moderator actions')).toEqual([
      'Remove',
    ])
  })

  it('B14: a community-removed placeholder with restore offers community Restore and no community Remove', async () => {
    await mountComment(removedByCommunity({ communityModeration: ['restore'] }))
    const menu = await openMenu()

    expect(sectionLabels(menu, 'Community moderator actions')).toEqual([
      'Restore',
    ])
  })
})

describe('community moderator Ban author entry', () => {
  it.each([
    {
      name: 'remove, restore and ban-author tokens',
      viewer: { communityModeration: ['remove', 'restore', 'ban-author'] },
      offered: true,
    },
    {
      name: 'ban-author token only',
      viewer: { communityModeration: ['ban-author'] },
      offered: true,
      section: ['Ban author'],
    },
    {
      name: 'remove token only',
      viewer: { communityModeration: ['remove'] },
      offered: false,
    },
    {
      name: 'no tokens',
      viewer: undefined,
      offered: false,
    },
  ] satisfies {
    name: string
    viewer: CommentView['viewer']
    offered: boolean
    section?: string[]
  }[])(
    'B5: $name offers Ban author in the community section: $offered',
    async ({ viewer, offered, section }) => {
      await mountComment(liveComment(viewer))

      const menu = await openMenu()

      const items = menuItemsLabelled(menu, 'Ban author')
      if (offered) {
        expect(items, 'exactly one Ban author item').toHaveLength(1)
        const [item] = items
        if (!item) throw new Error('Missing Ban author item')
        expect(sectionHeadingOf(menu, item)).toBe('Community moderator actions')
        if (section) {
          expect(sectionLabels(menu, 'Community moderator actions')).toEqual(
            section,
          )
        }
      } else {
        expect(items, 'no Ban author item').toEqual([])
      }
    },
  )
})

describe('authority choice menu entries', () => {
  it.each([
    {
      name: 'remove in both lists',
      comment: () =>
        liveComment({
          moderation: ['remove'],
          communityModeration: ['remove'],
        }),
      label: 'Remove' as const,
      heading: undefined,
      choice: true,
    },
    {
      name: 'restore in both lists',
      comment: () =>
        removedByCommunity({
          moderation: ['restore'],
          communityModeration: ['restore'],
        }),
      label: 'Restore' as const,
      heading: undefined,
      choice: true,
    },
    {
      name: 'remove only in moderation',
      comment: () => liveComment({ moderation: ['remove'] }),
      label: 'Remove' as const,
      heading: 'Server admin actions',
      choice: false,
    },
    {
      name: 'remove only in communityModeration',
      comment: () => liveComment({ communityModeration: ['remove'] }),
      label: 'Remove' as const,
      heading: 'Community moderator actions',
      choice: false,
    },
  ])(
    'B2: $name shows one $label item whose modal offers Act as: $choice',
    async ({ comment, label, heading, choice }) => {
      await mountComment(comment())
      const menu = await openMenu()

      const items = menuItemsLabelled(menu, label)
      expect(items, `exactly one ${label} item`).toHaveLength(1)
      const [item] = items
      if (!item) throw new Error(`Missing ${label} item`)
      if (heading) expect(sectionHeadingOf(menu, item)).toBe(heading)

      item.click()
      const dialog = await anyDialog()
      if (choice) {
        expect(actAsGroup(dialog), 'an Act as group').toBeDefined()
      } else {
        expect(actAsGroup(dialog), 'no Act as group').toBeUndefined()
      }
    },
    30_000,
  )

  it("B2: the choice carries the community DID of the comment's post", async () => {
    apiMocks.getActorRoles.mockResolvedValue({
      actor: 'did:plc:moderator' as DID,
      roles: [
        {
          community: 'did:plc:linkedcommunity' as DID,
          role: 'moderator',
          createdAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    })
    await mountComment(
      liveComment({ moderation: ['remove'], communityModeration: ['remove'] }),
      {
        uri: postUri,
        community: { did: 'did:plc:linkedcommunity', name: 'linked' },
      },
    )
    const menu = await openMenu()
    const [item, ...extra] = menuItemsLabelled(menu, 'Remove')
    expect(extra, 'exactly one Remove item').toEqual([])
    if (!item) throw new Error('Missing Remove item')

    item.click()
    const dialog = await anyDialog()
    await vi.waitFor(
      () => {
        client.flushSync()
        expect(checkedAuthority(dialog)).toBe('Community')
      },
      { timeout: 5_000, interval: 5 },
    )
  }, 30_000)
})

describe('settled community actions', () => {
  it.each([
    {
      mode: 'remove' as const,
      outcome: 'Applied',
      alreadyApplied: false,
      refreshFails: false,
      toastType: 'success',
      toastText: 'Comment removed from the community.',
    },
    {
      mode: 'remove' as const,
      outcome: 'AlreadyApplied',
      alreadyApplied: true,
      refreshFails: false,
      toastType: 'success',
      toastText: 'This comment was already removed from the community.',
    },
    {
      mode: 'remove' as const,
      outcome: 'AppliedRefreshFailed',
      alreadyApplied: false,
      refreshFails: true,
      toastType: 'warning',
      toastText: 'Comment removed, but the view could not refresh.',
    },
    {
      mode: 'restore' as const,
      outcome: 'Applied',
      alreadyApplied: false,
      refreshFails: false,
      toastType: 'success',
      toastText: 'Comment restored to the community.',
    },
    {
      mode: 'restore' as const,
      outcome: 'AlreadyApplied',
      alreadyApplied: true,
      refreshFails: false,
      toastType: 'success',
      toastText: 'This comment was already restored to the community.',
    },
    {
      mode: 'restore' as const,
      outcome: 'AppliedRefreshFailed',
      alreadyApplied: false,
      refreshFails: true,
      toastType: 'warning',
      toastText: 'Comment restored, but the view could not refresh.',
    },
  ])(
    'B15b: a $mode that settles $outcome clears cached feeds and shows its toast',
    async ({ mode, alreadyApplied, refreshFails, toastText, toastType }) => {
      const { feeds } = await import('$lib/feature/feeds/feed.svelte')
      feeds.set('/c/[handle=handle]/post/[owner=actor]/[rkey]', {} as never)
      const result = { uri: commentUri, version: 8, alreadyApplied }
      apiMocks.getCommunityState.mockResolvedValue(
        communityState(mode === 'restore'),
      )
      apiMocks.removeComment.mockResolvedValue(result)
      apiMocks.restoreComment.mockResolvedValue(result)
      if (refreshFails) {
        apiMocks.getComments.mockRejectedValue(new TypeError('network down'))
      } else {
        apiMocks.getComments.mockResolvedValue({
          post,
          comments: [
            {
              comment:
                mode === 'remove'
                  ? removedByCommunity({ communityModeration: ['restore'] })
                  : liveComment({ communityModeration: ['remove'] }),
            },
          ],
        })
      }

      if (mode === 'remove') {
        await mountComment(liveComment({ communityModeration: ['remove'] }))
        await confirmCommunityRemove()
      } else {
        await mountComment(
          removedByCommunity({ communityModeration: ['restore'] }),
        )
        await confirmCommunityRestore()
      }

      await vi.waitFor(
        () =>
          expect(toast).toHaveBeenCalledWith(
            expect.objectContaining({
              content: toastText,
              type: toastType,
            }),
          ),
        { timeout: 5_000, interval: 5 },
      )
      expect(feeds.size).toBe(0)
    },
    30_000,
  )
})

describe('community permission lost', () => {
  it('B18: after Forbidden and a re-read without community tokens, the menu has no community section', async () => {
    apiMocks.getCommunityState.mockResolvedValue(communityState(false))
    apiMocks.removeComment.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not a moderator'),
    )
    apiMocks.getComments.mockResolvedValue({
      post,
      comments: [{ comment: liveComment() }],
    })
    await mountComment(liveComment({ communityModeration: ['remove'] }))

    await confirmCommunityRemove()
    const dialog = await openDialog('Remove from community')
    await vi.waitFor(
      () => {
        client.flushSync()
        expect(dialog.textContent).toContain(
          'You are no longer a moderator of this community.',
        )
      },
      { timeout: 5_000, interval: 5 },
    )
    dialogButton(dialog, 'Cancel').click()
    await vi.waitFor(
      () => {
        client.flushSync()
        expect(document.body.textContent).not.toContain('Remove from community')
      },
      { timeout: 5_000, interval: 5 },
    )

    const menu = await openMenu()
    expect(sectionLabels(menu, 'Community moderator actions')).toBeUndefined()
    expect(menu.textContent).toContain('Report')
  }, 30_000)
})
