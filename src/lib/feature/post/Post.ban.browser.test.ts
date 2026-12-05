// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CommunityModerationState,
  PostView,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { DID, Handle } from '$lib/types/atproto'
import {
  confirmCommunityBan,
  dialogButton,
  dialogButtonLabels,
  expectDialogClosed,
  livePost,
  menuItemsLabelled,
  openDialog,
  communityEntry,
  openMenu,
  radioOptions,
  typeInto,
} from './community-moderation.test-helpers'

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
    url: new URL('http://localhost/c/community.test'),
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
  banAccount: vi.fn<CovesClient['banAccount']>(),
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
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.getActorRoles.mockResolvedValue({
    actor: 'did:plc:moderator' as DID,
    roles: [],
  })
  const { settings } = await import('$lib/app/state/settings.svelte')
  settings.view = 'cozy'
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  modalsTarget = document.createElement('div')
  document.body.append(target, modalsTarget)
}, 30_000)

afterEach(async () => {
  for (const component of mounted) {
    await client.unmount(component, { outro: false })
  }
  mounted = []
  target.remove()
  modalsTarget.remove()
  const { feeds } = await import('$lib/feature/feeds/feed.svelte')
  feeds.clear()
  const { unavailablePosts } = await import('./unavailable-posts.svelte')
  unavailablePosts.clear()
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  modals.adminAction = { open: false, request: undefined }
  modals.communityAction = { open: false, request: undefined }
  // Also closes any slot the authority choice adds, so no dialog leaks on.
  for (const slot of Object.values(modals) as { open: boolean }[]) {
    slot.open = false
  }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Mounts a one-post feed card and the real moderation modals. */
async function mountFeedCard(post: PostView) {
  const Harness = (await import('./feed/PostFeed.test-harness.svelte')).default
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

/** Seeds a real cached feed, as a feed route would on first load. */
async function seedFeedCache() {
  const { feed, feeds } = await import('$lib/feature/feeds/feed.svelte')
  feed('/', () => Promise.resolve({ feed: [], params: {} }))
  expect(feeds.has('/')).toBe(true)
  return feeds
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

const authorDid = 'did:plc:alice' as DID

/** A live post by @alice.local.coves.dev in community did:plc:community. */
function alicePost(viewer?: PostView['viewer']): PostView {
  return {
    ...livePost('A post by Alice', viewer),
    author: { did: authorDid, handle: 'alice.local.coves.dev' as Handle },
  }
}

const banTokens: PostView['viewer'] = {
  saved: false,
  communityModeration: ['remove', 'ban-author'],
}

const accountState: CommunityModerationState = {
  community: 'did:plc:community' as DID,
  subject: authorDid,
  kind: 'account',
  version: 7,
}

function banInput(): Record<string, unknown> {
  const call = apiMocks.banAccount.mock.calls.at(-1)
  if (!call) throw new Error('banAccount was not called')
  return { ...call[0] }
}

describe('ban modal from the post menu', () => {
  it('B6: names the author and offers the durations with 7 days checked', async () => {
    await mountFeedCard(alicePost(banTokens))

    communityEntry(await openMenu(target), 'Ban author').click()
    const dialog = await openDialog('Ban from community')

    expect(dialog.textContent).toContain('@alice.local.coves.dev')
    expect(radioOptions(dialog)).toEqual([
      { label: '3 days', checked: false },
      { label: '7 days', checked: true },
      { label: '30 days', checked: false },
      { label: '90 days', checked: false },
      { label: '365 days', checked: false },
      { label: 'Permanent', checked: false },
    ])
    expect(dialog.textContent).toContain('Shown to the banned account.')
  }, 30_000)
})

describe('ban from the post menu', () => {
  it.each([
    { duration: undefined, name: '7 days kept', hasExpiry: true },
    { duration: 'Permanent', name: 'Permanent chosen', hasExpiry: false },
  ])(
    'B7: $name bans the author, closes, toasts and shows the re-read post',
    async ({ duration, hasExpiry }) => {
      const feeds = await seedFeedCache()
      apiMocks.getCommunityState.mockResolvedValue(accountState)
      apiMocks.banAccount.mockResolvedValue({
        uri: 'at://did:plc:community/social.coves.community.ban/ban1' as AtUri,
        version: 8,
        alreadyApplied: false,
      })
      apiMocks.getPost.mockResolvedValue(
        alicePost({ saved: false, communityModeration: ['remove'] }),
      )
      await mountFeedCard(alicePost(banTokens))

      await confirmCommunityBan(target, { reason: 'Spam links', duration })
      await expectToast(
        'success',
        'Banned @alice.local.coves.dev from the community.',
      )

      expect(apiMocks.getCommunityState).toHaveBeenCalledWith({
        subject: 'did:plc:alice',
        community: 'did:plc:community',
      })
      const input = banInput()
      expect(input).toMatchObject({
        subject: 'did:plc:alice',
        community: 'did:plc:community',
        reason: 'Spam links',
      })
      expect('expiresAt' in input, 'expiresAt key present').toBe(hasExpiry)
      await expectDialogClosed('Ban from community')
      expect(feeds.has('/')).toBe(false)
      expect(apiMocks.getPost).toHaveBeenCalled()
      const menu = await openMenu(target)
      expect(menuItemsLabelled(menu, 'Ban author')).toEqual([])
      expect(menuItemsLabelled(menu, 'Remove')).toHaveLength(1)
    },
    30_000,
  )

  it('B7: a ban whose post re-read fails closes, clears feeds and warns', async () => {
    const feeds = await seedFeedCache()
    apiMocks.getCommunityState.mockResolvedValue(accountState)
    apiMocks.banAccount.mockResolvedValue({
      uri: 'at://did:plc:community/social.coves.community.ban/ban1' as AtUri,
      version: 8,
      alreadyApplied: false,
    })
    apiMocks.getPost.mockRejectedValue(new TypeError('network down'))
    await mountFeedCard(alicePost(banTokens))

    await confirmCommunityBan(target)

    await expectToast(
      'warning',
      'Banned @alice.local.coves.dev, but the view could not refresh.',
    )
    await expectDialogClosed('Ban from community')
    expect(feeds.has('/')).toBe(false)
  }, 30_000)

  it('B7: alreadyApplied shows the already-banned info toast', async () => {
    apiMocks.getCommunityState.mockResolvedValue(accountState)
    apiMocks.banAccount.mockResolvedValue({
      uri: 'at://did:plc:community/social.coves.community.ban/ban1' as AtUri,
      version: 8,
      alreadyApplied: true,
    })
    apiMocks.getPost.mockResolvedValue(
      alicePost({ saved: false, communityModeration: ['remove'] }),
    )
    await mountFeedCard(alicePost(banTokens))

    await confirmCommunityBan(target)

    await expectToast(
      'info',
      '@alice.local.coves.dev was already banned from the community.',
    )
  }, 30_000)

  it('B9: SubjectHoldsRole shows the role message with only Cancel', async () => {
    apiMocks.getCommunityState.mockResolvedValue(accountState)
    apiMocks.banAccount.mockRejectedValue(
      new XrpcError(400, 'SubjectHoldsRole', 'subject holds a role'),
    )
    await mountFeedCard(alicePost(banTokens))

    const dialog = await confirmCommunityBan(target)

    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.textContent).toContain(
        '@alice.local.coves.dev holds a role in this community. Remove their role before banning them.',
      )
    }, wait)
    expect(dialogButtonLabels(dialog)).toEqual(['Cancel'])
  }, 30_000)
})

describe('ban errors from the post menu', () => {
  it.each([
    {
      error: new XrpcError(409, 'StateConflict', 'state changed'),
      message: 'The moderation state changed. Review it before trying again.',
      next: 'ban again',
    },
    {
      error: new XrpcError(409, 'IdempotencyConflict', 'key reused'),
      message:
        'This request conflicted with an earlier one. Confirm again to send it as new.',
      next: 'ban again',
    },
    {
      error: new XrpcError(503, 'ModerationUnavailable', 'try later'),
      message: 'The service is temporarily unavailable. Try again.',
      next: 'retry',
    },
    {
      error: new XrpcError(429, 'RateLimitExceeded', 'slow down'),
      message: 'You have reached the ban limit for now. Try again later.',
      next: 'none',
    },
    {
      error: new XrpcError(403, 'Forbidden', 'not a moderator'),
      message: 'You are no longer a moderator of this community.',
      next: 'post re-read',
    },
  ] as const)(
    'B10: $error.errorName shows its message ($next)',
    async ({ error, message, next }) => {
      apiMocks.getCommunityState.mockResolvedValue(accountState)
      apiMocks.banAccount.mockRejectedValueOnce(error).mockResolvedValue({
        uri: 'at://did:plc:community/social.coves.community.ban/ban1' as AtUri,
        version: 8,
        alreadyApplied: false,
      })
      apiMocks.getPost.mockResolvedValue(
        alicePost({ saved: false, communityModeration: ['remove'] }),
      )
      await mountFeedCard(alicePost(banTokens))

      const dialog = await confirmCommunityBan(target)

      await vi.waitFor(() => {
        client.flushSync()
        expect(dialog.textContent).toContain(message)
      }, wait)
      if (next === 'ban again') {
        const ban = dialogButton(dialog, 'Ban')
        expect(ban.disabled, 'Ban can be pressed again').toBe(false)
        ban.click()
        await vi.waitFor(
          () => expect(apiMocks.banAccount).toHaveBeenCalledTimes(2),
          wait,
        )
      } else if (next === 'retry') {
        dialogButton(dialog, 'Retry').click()
        await vi.waitFor(
          () => expect(apiMocks.banAccount).toHaveBeenCalledTimes(2),
          wait,
        )
      } else if (next === 'post re-read') {
        expect(apiMocks.getPost).toHaveBeenCalled()
        expect(dialogButtonLabels(dialog)).toEqual(['Cancel'])
        dialogButton(dialog, 'Cancel').click()
        await expectDialogClosed('Ban from community')
        const menu = await openMenu(target)
        expect(menuItemsLabelled(menu, 'Ban author')).toEqual([])
      }
    },
    30_000,
  )
})

describe('ban reason limit', () => {
  it.each([
    { name: '2001 ASCII characters', reason: 'a'.repeat(2001), enabled: false },
    { name: '2000 ASCII characters', reason: 'a'.repeat(2000), enabled: true },
    { name: '2000 emoji', reason: '👍'.repeat(2000), enabled: true },
    {
      name: '2000 combining-accent graphemes',
      reason: 'e\u0301'.repeat(2000),
      enabled: true,
    },
  ])(
    'B11: a reason of $name leaves Ban enabled: $enabled',
    async ({ reason, enabled }) => {
      await mountFeedCard(alicePost(banTokens))

      communityEntry(await openMenu(target), 'Ban author').click()
      const dialog = await openDialog('Ban from community')
      await typeInto(dialog, 'Reason (optional)', reason)

      expect(dialogButton(dialog, 'Ban').disabled).toBe(!enabled)
    },
    30_000,
  )
})
