// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { goto, invalidateAll } from '$app/navigation'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  CommunityModerationState,
  CommunityRosterMutationOutput,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { DID } from '$lib/types/atproto'
import {
  COMMUNITY_DID,
  buttonIn,
  collapsed,
  control,
  installInstantAnimations,
  profileLookup,
  stubObservers,
} from '../bans/bans.test-helpers'
import {
  ALICE_DID,
  CAROL_DID,
  DAVE_DID,
  TEAM_ROSTER,
  roster,
  teamDom,
  teamHandles,
  type TeamViewer,
  teamPageData,
} from './team.test-helpers'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
type PageState = { openModals?: string[] }
const pageState = vi.hoisted((): PageState => ({ openModals: [] }))
vi.mock('$app/state', () => ({
  page: {
    get state() {
      return pageState
    },
    url: new URL('http://localhost/c/c-modarea.coves.social/settings/team'),
  },
  navigating: { to: null },
}))
/**
 * SvelteKit's history rules: shallow pushState/replaceState keep the
 * entry's navigation index, goto adds one unless it replaces, and a popstate
 * to an entry with the current navigation index only swaps the URL and state,
 * leaving the rendered route in place.
 */
const router = vi.hoisted(() => {
  type Entry = { url: string; navigation: number; state: PageState }
  const model = {
    entries: [] as Entry[],
    index: 0,
    rendered: '',
    reset(urls: string[]): void {
      model.entries = urls.map((url, navigation) => ({
        url,
        navigation,
        state: {},
      }))
      model.index = urls.length - 1
      model.rendered = urls[model.index] ?? ''
    },
    current(): Entry {
      const entry = model.entries[model.index]
      if (!entry) throw new Error('no current history entry')
      return entry
    },
    push(entry: Entry): void {
      model.entries.splice(model.index + 1, Infinity, entry)
      model.index += 1
    },
    /** Browser Back; returns the URL shown and the route rendered. */
    back(): { url: string; rendered: string } {
      const from = model.current()
      model.index -= 1
      const to = model.current()
      if (to.navigation !== from.navigation) model.rendered = to.url
      return { url: to.url, rendered: model.rendered }
    },
  }
  return model
})
vi.mock('$app/navigation', () => ({
  goto: vi.fn(async (url: string, opts?: { replaceState?: boolean }) => {
    // The real goto loads the route before it touches history.
    await new Promise((resolve) => setTimeout(resolve))
    const navigation =
      router.current().navigation + (opts?.replaceState ? 0 : 1)
    const entry = { url, navigation, state: {} }
    if (opts?.replaceState) router.entries[router.index] = entry
    else router.push(entry)
    router.rendered = url
  }),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  pushState: (_url: string, next: PageState) => {
    const { url, navigation } = router.current()
    router.push({ url, navigation, state: { ...next } })
    Object.assign(pageState, next)
  },
  replaceState: (_url: string, next: PageState) => {
    router.current().state = { ...next }
    Object.assign(pageState, next)
  },
}))
const api = vi.hoisted(() => ({
  getModerators: vi.fn<CovesClient['getModerators']>(),
  getProfile: vi.fn<CovesClient['getProfile']>(),
  getCommunityState: vi.fn<CovesClient['getCommunityState']>(),
  removeModerator: vi.fn<CovesClient['removeModerator']>(),
  resignModerator: vi.fn<CovesClient['resignModerator']>(),
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: {
    current: {
      type: 'authenticated',
      did: 'did:plc:viewer',
      handle: 'viewer.test',
      jwt: 'authenticated',
    },
    isAuthenticated: true,
    meta: { profile: 'viewer' },
    sessionExpired: false,
    isMod: () => false,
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
vi.mock('svelte/transition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('svelte/transition')>()),
  slide: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

import TeamPage from './+page.svelte'

installInstantAnimations()

const OWNER_WITH_REMOVE: TeamViewer = {
  role: 'owner',
  communityModeration: ['grant-role', 'remove-role', 'transfer-ownership'],
}
const MODERATOR: TeamViewer = {
  role: 'moderator',
  communityModeration: ['ban-account', 'unban-account'],
}

/** The roster after the server-side change: B gone, D (dave.test) added. */
const ROSTER_AFTER = roster(ALICE_DID, [CAROL_DID, DAVE_DID])

let target: HTMLDivElement
let modalsTarget: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']>[] = []

const { profileLinkTo, rowOf, waitForProfileLinkTo } = teamDom({
  target: () => target,
  flush: () => client.flushSync(),
})

beforeEach(async () => {
  stubObservers()
  for (const method of Object.values(api)) method.mockReset()
  toast.mockReset()
  vi.mocked(goto).mockClear()
  vi.mocked(invalidateAll).mockClear()
  pageState.openModals = []
  router.reset([
    '/c/modarea.coves.social',
    '/c/c-modarea.coves.social/settings/team',
  ])
  api.getModerators.mockResolvedValue(TEAM_ROSTER)
  api.getProfile.mockImplementation(profileLookup(teamHandles))
  // The roster state is version 7 until a conflict re-read, then 8.
  let stateReads = 0
  api.getCommunityState.mockImplementation(({ subject, community }) => {
    stateReads += 1
    return Promise.resolve({
      community: community ?? COMMUNITY_DID,
      subject,
      kind: 'roster',
      version: stateReads === 1 ? 7 : 8,
    } satisfies CommunityModerationState)
  })
  api.removeModerator.mockImplementation((input) =>
    Promise.resolve({
      community: input.community,
      subject: input.subject,
      version: 8,
    } satisfies CommunityRosterMutationOutput),
  )
  api.resignModerator.mockImplementation((input) =>
    Promise.resolve({
      community: input.community,
      subject: 'did:plc:viewer' as DID,
      version: 8,
    } satisfies CommunityRosterMutationOutput),
  )
  client = await import('svelte')
  target = document.createElement('div')
  modalsTarget = document.createElement('div')
  document.body.append(target, modalsTarget)
})

afterEach(async () => {
  for (const component of mounted) {
    await client.unmount(component, { outro: false })
  }
  mounted = []
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  for (const slot of Object.values(modals) as { open: boolean }[]) {
    slot.open = false
  }
  target.remove()
  modalsTarget.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Mounts the Team page and, beside it, the shared moderation modal host. */
async function mountPage(viewer: TeamViewer): Promise<void> {
  const ModerationModals = (
    await import('$lib/feature/moderation/ModerationModals.svelte')
  ).default
  mounted.push(
    client.mount(TeamPage, {
      target,
      props: { data: teamPageData(viewer) },
      intro: false,
    }),
    client.mount(ModerationModals, { target: modalsTarget, intro: false }),
  )
  client.flushSync()
}

/** Waits until all three fixture rows (A, B, C) have rendered. */
async function waitForTeam(): Promise<void> {
  await waitForProfileLinkTo('/profile/alice.test')
  await waitForProfileLinkTo('/profile/bob.test')
  await waitForProfileLinkTo('/profile/carol.test')
}

/** Waits until the second roster answer (A, C, D; no B) has rendered. */
async function waitForRosterAfter(): Promise<void> {
  await waitForProfileLinkTo('/profile/dave.test')
  await vi.waitFor(() => {
    client.flushSync()
    expect(profileLinkTo('/profile/bob.test'), 'B after re-read').toBe(
      undefined,
    )
  })
  expect(profileLinkTo('/profile/alice.test')).toBeDefined()
  expect(profileLinkTo('/profile/carol.test')).toBeDefined()
}

function dialogs(): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('[role="dialog"]')]
}

/** The open dialog whose text contains `title`. */
async function waitForDialog(title: string): Promise<HTMLElement> {
  let found: HTMLElement | undefined
  await vi.waitFor(() => {
    client.flushSync()
    found = dialogs().find((dialog) => collapsed(dialog).includes(title))
    expect(found, `dialog "${title}"`).toBeDefined()
  })
  if (!found) throw new Error(`dialog "${title}" not found`)
  return found
}

/** The confirm button of the open dialog titled `title`. */
async function dialogButton(
  title: string,
  text: string,
): Promise<HTMLElement | undefined> {
  return buttonIn(await waitForDialog(title), text)
}

/** `message` shows on the page or in a dialog, or went out as a toast. */
async function waitForMessage(message: string): Promise<void> {
  await vi.waitFor(() => {
    client.flushSync()
    const shown = collapsed(document.body).includes(message)
    const toasted = toast.mock.calls.some(
      ([options]: unknown[]) =>
        typeof options === 'object' &&
        options !== null &&
        (options as { content?: unknown }).content === message,
    )
    expect(shown || toasted, `message "${message}"`).toBe(true)
  })
}

function click(element: HTMLElement | undefined, name: string): void {
  expect(element, name).toBeDefined()
  element?.click()
  client.flushSync()
}

const REMOVE_B_TITLE = 'Remove @bob.test as a moderator?'
const RESIGN_TITLE = 'Resign as a moderator?'

/** Opens the Remove dialog for B's row and returns it. */
async function openRemoveB(): Promise<HTMLElement> {
  await waitForTeam()
  const rowB = rowOf(await waitForProfileLinkTo('/profile/bob.test'))
  click(buttonIn(rowB, 'Remove'), "Remove on B's row")
  return await waitForDialog(REMOVE_B_TITLE)
}

/** Opens the Resign dialog and returns it. */
async function openResign(): Promise<HTMLElement> {
  await waitForTeam()
  click(control('Resign'), 'Resign')
  return await waitForDialog(RESIGN_TITLE)
}

describe('removing a moderator', () => {
  it('U4: confirming Remove on B removes B, drops the row and toasts success', async () => {
    await mountPage(OWNER_WITH_REMOVE)

    await openRemoveB()
    click(await dialogButton(REMOVE_B_TITLE, 'Remove'), 'Remove in the dialog')

    await vi.waitFor(() => {
      client.flushSync()
      expect(profileLinkTo('/profile/bob.test'), "B's row").toBeUndefined()
    })
    expect(api.removeModerator).toHaveBeenCalledWith(
      expect.objectContaining({
        community: 'did:plc:modareacommunityabcdefg',
        subject: 'did:plc:teammodbobbbbbbbbbbbbbbb',
      }),
    )
    expect(profileLinkTo('/profile/alice.test')).toBeDefined()
    expect(profileLinkTo('/profile/carol.test')).toBeDefined()
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'success',
        content: 'Removed @bob.test as a moderator.',
      }),
    )
  })

  it('U4: a roster read still in flight when Remove succeeds does not bring the row back', async () => {
    let releaseStaleRead: () => void = () => {}
    api.getModerators.mockResolvedValueOnce(TEAM_ROSTER).mockReturnValueOnce(
      new Promise((resolve) => {
        releaseStaleRead = () => resolve(TEAM_ROSTER)
      }),
    )
    api.removeModerator.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'version moved'),
    )
    await mountPage(OWNER_WITH_REMOVE)

    await openRemoveB()
    click(await dialogButton(REMOVE_B_TITLE, 'Remove'), 'Remove in the dialog')
    await waitForMessage(
      'The moderation state changed. Review it before trying again.',
    )
    expect(api.getModerators).toHaveBeenCalledTimes(2)

    click(
      await dialogButton(REMOVE_B_TITLE, 'Remove'),
      'Remove in the dialog again',
    )
    await vi.waitFor(() => {
      client.flushSync()
      expect(profileLinkTo('/profile/bob.test'), "B's row").toBeUndefined()
    })

    releaseStaleRead()
    await new Promise((resolve) => setTimeout(resolve, 0))
    client.flushSync()
    expect(profileLinkTo('/profile/bob.test'), "B's row").toBeUndefined()
  })

  it('U4: Remove succeeding while a re-read is loading after a failed one does not leave the spinner', async () => {
    let releaseHeldRead: () => void = () => {}
    api.getModerators
      .mockResolvedValueOnce(TEAM_ROSTER)
      .mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'down'),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          releaseHeldRead = () => resolve(TEAM_ROSTER)
        }),
      )
      .mockResolvedValue(ROSTER_AFTER)
    api.removeModerator
      .mockRejectedValueOnce(
        new XrpcError(409, 'StateConflict', 'version moved'),
      )
      .mockRejectedValueOnce(
        new XrpcError(409, 'StateConflict', 'version moved'),
      )
    await mountPage(OWNER_WITH_REMOVE)

    await openRemoveB()
    click(await dialogButton(REMOVE_B_TITLE, 'Remove'), 'Remove in the dialog')
    await vi.waitFor(() => {
      client.flushSync()
      expect(collapsed(target)).toContain('The team could not load.')
    })

    click(
      await dialogButton(REMOVE_B_TITLE, 'Remove'),
      'Remove in the dialog again',
    )
    await vi.waitFor(() => {
      client.flushSync()
      expect(api.getModerators).toHaveBeenCalledTimes(3)
      expect(target.querySelector('[role="status"]'), 'spinner').not.toBeNull()
    })

    click(
      await dialogButton(REMOVE_B_TITLE, 'Remove'),
      'Remove in the dialog a third time',
    )
    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'success' }),
      )
    })

    releaseHeldRead()
    await vi.waitFor(() => {
      client.flushSync()
      expect(target.querySelector('[role="status"]'), 'spinner').toBeNull()
      expect(profileLinkTo('/profile/alice.test')).toBeDefined()
    })
    expect(profileLinkTo('/profile/bob.test'), "B's row").toBeUndefined()
  })
})

describe('resigning', () => {
  it('U5: confirming Resign resigns and leaves for the community page', async () => {
    // Going Back while the goto is in flight would abort it in SvelteKit.
    const back = vi.spyOn(window.history, 'back')
    await mountPage(MODERATOR)

    await openResign()
    click(await dialogButton(RESIGN_TITLE, 'Resign'), 'Resign in the dialog')

    await vi.waitFor(() => {
      expect(goto).toHaveBeenCalledWith(
        '/c/modarea.coves.social',
        expect.objectContaining({ invalidateAll: true }),
      )
    })
    client.flushSync()
    expect(back).not.toHaveBeenCalled()
    expect(pageState.openModals).toEqual([])
    expect(api.resignModerator).toHaveBeenCalledWith(
      expect.objectContaining({ community: 'did:plc:modareacommunityabcdefg' }),
    )
  })

  it('U5: resigning evicts the cached community feed before leaving for it', async () => {
    const { feeds } = await import('$lib/feature/feeds/feed.svelte')
    feeds.set('/c/[handle=handle]', {} as never)
    let cachedAtGoto: boolean | undefined
    vi.mocked(goto).mockImplementationOnce(async () => {
      cachedAtGoto = feeds.has('/c/[handle=handle]')
    })
    await mountPage(MODERATOR)

    await openResign()
    click(await dialogButton(RESIGN_TITLE, 'Resign'), 'Resign in the dialog')

    await vi.waitFor(() => {
      expect(goto).toHaveBeenCalled()
    })
    expect(cachedAtGoto, 'feed cached when goto ran').toBe(false)
  })

  it('U5: Back after resigning renders the page its URL names', async () => {
    await mountPage(MODERATOR)

    await openResign()
    click(await dialogButton(RESIGN_TITLE, 'Resign'), 'Resign in the dialog')
    await vi.waitFor(() => {
      expect(router.rendered).toBe('/c/modarea.coves.social')
    })
    client.flushSync()

    const shown = router.back()
    expect(shown.rendered, `route rendered at ${shown.url}`).toBe(shown.url)
    // The dialog's marker must not come back with the entry.
    expect(router.current().state.openModals ?? []).toEqual([])
  })
})

type Flow = 'remove' | 'resign'

const flows = {
  remove: {
    viewer: OWNER_WITH_REMOVE,
    open: openRemoveB,
    title: REMOVE_B_TITLE,
    confirm: 'Remove',
    procedure: () => api.removeModerator,
  },
  resign: {
    viewer: MODERATOR,
    open: openResign,
    title: RESIGN_TITLE,
    confirm: 'Resign',
    procedure: () => api.resignModerator,
  },
} as const

function procedureCalls(flow: Flow): unknown[] {
  return flows[flow].procedure().mock.calls.map(([input]) => input)
}

describe('role errors re-read the roster', () => {
  it.each([
    {
      flow: 'remove',
      code: 'CannotRemoveOwner',
      message: "@bob.test is the community's owner and cannot be removed.",
    },
    {
      flow: 'remove',
      code: 'RoleNotFound',
      message: '@bob.test is no longer a moderator of this community.',
    },
    {
      flow: 'resign',
      code: 'OwnerMustTransfer',
      message: 'You are the owner. Transfer ownership before you resign.',
    },
    {
      flow: 'resign',
      code: 'RoleNotFound',
      message: 'You no longer hold a moderator role in this community.',
    },
  ] as const)(
    'U6: $flow failing with $code shows its message and renders the re-read roster',
    async ({ flow, code, message }) => {
      const { viewer, open, title, confirm, procedure } = flows[flow]
      api.getModerators
        .mockResolvedValueOnce(TEAM_ROSTER)
        .mockResolvedValue(ROSTER_AFTER)
      procedure().mockRejectedValue(new XrpcError(400, code, 'role error'))
      await mountPage(viewer)

      await open()
      click(await dialogButton(title, confirm), `${confirm} in the dialog`)

      await waitForMessage(message)
      await waitForRosterAfter()
    },
  )
})

describe('retry rules', () => {
  it.each(['remove', 'resign'] as const)(
    'U7: %s StateConflict shows its message, re-reads the roster, and sends again only on a new confirm',
    async (flow) => {
      const { viewer, open, title, confirm, procedure } = flows[flow]
      api.getModerators
        .mockResolvedValueOnce(TEAM_ROSTER)
        .mockResolvedValue(ROSTER_AFTER)
      procedure().mockRejectedValueOnce(
        new XrpcError(409, 'StateConflict', 'version moved'),
      )
      await mountPage(viewer)

      await open()
      click(await dialogButton(title, confirm), `${confirm} in the dialog`)

      await waitForMessage(
        'The moderation state changed. Review it before trying again.',
      )
      await waitForRosterAfter()
      expect(procedureCalls(flow)).toHaveLength(1)

      click(
        await dialogButton(title, confirm),
        `${confirm} in the dialog again`,
      )
      await vi.waitFor(() => {
        expect(procedureCalls(flow)).toHaveLength(2)
      })
    },
  )

  it.each(['remove', 'resign'] as const)(
    'U7: %s IdempotencyConflict shows its message and confirming again sends a new key',
    async (flow) => {
      const { viewer, open, title, confirm, procedure } = flows[flow]
      procedure().mockRejectedValueOnce(
        new XrpcError(409, 'IdempotencyConflict', 'key reused'),
      )
      await mountPage(viewer)

      await open()
      click(await dialogButton(title, confirm), `${confirm} in the dialog`)

      await waitForMessage(
        'This request conflicted with an earlier one. Confirm again to send it as new.',
      )
      click(
        await dialogButton(title, confirm),
        `${confirm} in the dialog again`,
      )

      await vi.waitFor(() => {
        expect(procedureCalls(flow)).toHaveLength(2)
      })
      const [first, second] = procedureCalls(flow) as {
        idempotencyKey: string
      }[]
      expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey)
    },
  )

  it.each(['remove', 'resign'] as const)(
    'U7: %s ModerationUnavailable offers Retry, which sends the same call',
    async (flow) => {
      const { viewer, open, title, confirm, procedure } = flows[flow]
      procedure().mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'down'),
      )
      await mountPage(viewer)

      await open()
      click(await dialogButton(title, confirm), `${confirm} in the dialog`)

      await waitForMessage('The service is temporarily unavailable. Try again.')
      click(buttonIn(document.body, 'Retry'), 'Retry')

      await vi.waitFor(() => {
        expect(procedureCalls(flow)).toHaveLength(2)
      })
      const [first, second] = procedureCalls(flow)
      expect(first).toBeDefined()
      expect(second).toEqual(first)
    },
  )

  it.each(['remove', 'resign'] as const)(
    'U7: %s Forbidden says the viewer is no longer a moderator and invalidates the page data',
    async (flow) => {
      const { viewer, open, title, confirm, procedure } = flows[flow]
      procedure().mockRejectedValue(
        new XrpcError(403, 'Forbidden', 'not a moderator'),
      )
      await mountPage(viewer)

      await open()
      click(await dialogButton(title, confirm), `${confirm} in the dialog`)

      // The reload can swap the area for an error page, so a toast carries it.
      await vi.waitFor(() => {
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'error',
            content: 'You are no longer a moderator of this community.',
          }),
        )
        expect(invalidateAll).toHaveBeenCalled()
      })
    },
  )

  it.each(['remove', 'resign'] as const)(
    'U7: %s Forbidden evicts the cached community feed',
    async (flow) => {
      const { feeds } = await import('$lib/feature/feeds/feed.svelte')
      feeds.set('/c/[handle=handle]', {} as never)
      const { viewer, open, title, confirm, procedure } = flows[flow]
      procedure().mockRejectedValue(
        new XrpcError(403, 'Forbidden', 'not a moderator'),
      )
      await mountPage(viewer)

      await open()
      click(await dialogButton(title, confirm), `${confirm} in the dialog`)

      await vi.waitFor(() => {
        expect(invalidateAll).toHaveBeenCalled()
      })
      expect(feeds.has('/c/[handle=handle]')).toBe(false)
    },
  )

  it.each(['remove', 'resign'] as const)(
    'U7: %s RateLimitExceeded says there were too many requests',
    async (flow) => {
      const { viewer, open, title, confirm, procedure } = flows[flow]
      procedure().mockRejectedValueOnce(
        new XrpcError(429, 'RateLimitExceeded', 'slow down'),
      )
      await mountPage(viewer)

      await open()
      click(await dialogButton(title, confirm), `${confirm} in the dialog`)

      await waitForMessage('Too many requests. Try again later.')
    },
  )
})

describe('confirmation gates mutations', () => {
  it.each(['remove', 'resign'] as const)(
    'U8: Cancel in the %s dialog sends nothing and reads no state',
    async (flow) => {
      const { viewer, open } = flows[flow]
      await mountPage(viewer)

      const dialog = await open()
      click(buttonIn(dialog, 'Cancel'), 'Cancel in the dialog')
      await vi.waitFor(() => {
        client.flushSync()
        expect(dialogs()).toEqual([])
      })

      expect(api.removeModerator).not.toHaveBeenCalled()
      expect(api.resignModerator).not.toHaveBeenCalled()
      expect(api.getCommunityState).not.toHaveBeenCalled()
    },
  )
})
