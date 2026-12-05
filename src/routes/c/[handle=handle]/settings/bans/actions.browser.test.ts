// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CommunityBan,
  CommunityContentMutationOutput,
  CommunityModerationState,
  CommunityModerationToken,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { mockDefaultTimezone } from '$lib/feature/post/media/bluesky-time.fixture'
import type { DID } from '$lib/types/atproto'
import {
  COMMUNITY_DID,
  DID_A,
  DID_B,
  DID_C,
  ban,
  bansDom,
  bansPageData,
  buttonIn,
  collapsed,
  inputByLabel,
  installInstantAnimations,
  profileLookup,
  stubObservers,
} from './bans.test-helpers'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
type PageState = { openModals?: string[] }
const pageState = vi.hoisted(() => ({ openModals: [] as string[] }))
// Tests that press browser Back swap these for a reactive history.
const navigation = vi.hoisted(() => ({
  read: (): PageState => pageState,
  push: (next: PageState) => {
    Object.assign(pageState, next)
  },
  replace: (next: PageState) => {
    Object.assign(pageState, next)
  },
}))
vi.mock('$app/state', () => ({
  page: {
    get state() {
      return navigation.read()
    },
    url: new URL('http://localhost/c/c-modarea.coves.social/settings/bans'),
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  pushState: (_url: string, next: PageState) => navigation.push(next),
  replaceState: (_url: string, next: PageState) => navigation.replace(next),
}))
const api = vi.hoisted(() => ({
  listBans: vi.fn<CovesClient['listBans']>(),
  getProfile: vi.fn<CovesClient['getProfile']>(),
  getCommunityState: vi.fn<CovesClient['getCommunityState']>(),
  unbanAccount: vi.fn<CovesClient['unbanAccount']>(),
  resolveHandle: vi.fn<CovesClient['resolveHandle']>(),
  banAccount: vi.fn<CovesClient['banAccount']>(),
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

import BansPage from './+page.svelte'

installInstantAnimations()

const banA = ban(DID_A, { reason: 'Spam links' })
const banB = ban(DID_B, { reason: 'Flooding' })

const handles: Partial<Record<DID, string>> = {
  [DID_A]: 'alice.test',
  [DID_B]: 'bob.test',
  [DID_C]: 'carol.test',
}

const UNBAN_RESULT: CommunityContentMutationOutput = {
  uri: `at://${COMMUNITY_DID}/social.coves.community.ban/unban` as AtUri,
  version: 4,
  alreadyApplied: false,
}
const BAN_RESULT: CommunityContentMutationOutput = {
  uri: `at://${COMMUNITY_DID}/social.coves.community.ban/carol` as AtUri,
  version: 2,
  alreadyApplied: false,
}

/**
 * A small fake of the community's ban list: listBans answers from `listed`,
 * with an unbanned subject shown as ended and a newly banned one appended.
 */
let listed: CommunityBan[]
let ended: Set<string>
let banned: Map<string, CommunityBan>

let target: HTMLDivElement
let modalsTarget: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']>[] = []

const { profileLink, rowOf, waitForProfileLink, waitForText } = bansDom({
  target: () => target,
  flush: () => client.flushSync(),
})

beforeEach(async () => {
  stubObservers()
  mockDefaultTimezone('UTC')
  for (const method of Object.values(api)) method.mockReset()
  toast.mockReset()
  pageState.openModals = []
  listed = [banA, banB]
  ended = new Set()
  banned = new Map()
  api.listBans.mockImplementation(() =>
    Promise.resolve({
      bans: [
        ...listed.map((entry) =>
          ended.has(entry.subject) ? { ...entry, active: false } : entry,
        ),
        ...banned.values(),
      ],
    }),
  )
  api.getProfile.mockImplementation(profileLookup(handles))
  api.getCommunityState.mockImplementation(({ subject, community }) =>
    Promise.resolve({
      community: community ?? COMMUNITY_DID,
      subject,
      kind: 'account',
      version: 3,
    } satisfies CommunityModerationState),
  )
  api.unbanAccount.mockImplementation((input) => {
    ended.add(input.subject)
    return Promise.resolve(UNBAN_RESULT)
  })
  api.resolveHandle.mockImplementation(({ handle }) =>
    handle === 'carol.test'
      ? Promise.resolve({ did: DID_C })
      : Promise.reject(new XrpcError(400, 'InvalidRequest', 'not found')),
  )
  api.banAccount.mockImplementation((input) => {
    banned.set(input.subject, ban(input.subject))
    return Promise.resolve(BAN_RESULT)
  })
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

async function mountPage(
  communityModeration: CommunityModerationToken[] = [
    'ban-account',
    'unban-account',
  ],
): Promise<void> {
  const ModerationModals = (
    await import('$lib/feature/moderation/ModerationModals.svelte')
  ).default
  mounted.push(
    client.mount(BansPage, {
      target,
      props: { data: bansPageData(communityModeration) },
      intro: false,
    }),
    client.mount(ModerationModals, { target: modalsTarget, intro: false }),
  )
  client.flushSync()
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

async function waitForDialogText(
  dialog: HTMLElement,
  text: string,
): Promise<void> {
  await vi.waitFor(() => {
    client.flushSync()
    expect(collapsed(dialog)).toContain(text)
  })
}

async function waitForRowState(
  name: string,
  state: 'In force' | 'Ended',
): Promise<HTMLElement | undefined> {
  let row: HTMLElement | undefined
  await vi.waitFor(() => {
    client.flushSync()
    row = rowOf(profileLink(name))
    expect(collapsed(row)).toContain(state)
  })
  return row
}

function click(element: HTMLElement | undefined, name: string): void {
  expect(element, name).toBeDefined()
  element?.click()
  client.flushSync()
}

/** Opens the Unban confirm for `name`'s row. */
async function openUnban(name: string): Promise<HTMLElement> {
  const row = rowOf(await waitForProfileLink(name))
  expect(collapsed(row)).toContain('In force')
  click(buttonIn(row, 'Unban'), `Unban on ${name}'s row`)
  return await waitForDialog(`Unban @${name}?`)
}

/** Types `value` into "Ban an account" and submits it with "Find account". */
function findAccount(value: string): void {
  const input = inputByLabel('Ban an account')
  expect(input, '"Ban an account" input').toBeDefined()
  if (!input) return
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
  click(buttonIn(document.body, 'Find account'), '"Find account" button')
}

describe('unbanning from the Banned accounts page', () => {
  it('U5b: Cancel sends nothing; confirming unbans only the chosen row', async () => {
    await mountPage()

    const first = await openUnban('alice.test')
    click(buttonIn(first, 'Cancel'), 'Cancel in the dialog')
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialogs()).toEqual([])
    })
    expect(api.unbanAccount).not.toHaveBeenCalled()

    const second = await openUnban('bob.test')
    click(buttonIn(second, 'Unban'), 'Unban in the dialog')

    await waitForRowState('bob.test', 'Ended')
    expect(api.unbanAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'did:plc:bannedbobbbbbbbbbbbbbbbb',
        community: 'did:plc:modareacommunityabcdefg',
      }),
    )
    expect(collapsed(rowOf(profileLink('alice.test')))).toContain('In force')
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'success',
        content: 'Unbanned @bob.test.',
      }),
    )
  })

  it.each([
    {
      label: 'StateConflict',
      failure: new XrpcError(409, 'StateConflict', 'version moved'),
      message: 'The moderation state changed. Review it before trying again.',
    },
    {
      label: 'IdempotencyConflict',
      failure: new XrpcError(409, 'IdempotencyConflict', 'key reused'),
      message:
        'This request conflicted with an earlier one. Confirm again to send it as new.',
    },
    {
      label: 'RateLimitExceeded',
      failure: new XrpcError(429, 'RateLimitExceeded', 'slow down'),
      message: 'Too many requests. Try again later.',
    },
  ])(
    'U6: a $label unban failure shows its message, the ban stays in force, and confirming again ends it',
    async ({ failure, message }) => {
      api.unbanAccount.mockRejectedValueOnce(failure)
      await mountPage()

      const dialog = await openUnban('bob.test')
      click(buttonIn(dialog, 'Unban'), 'Unban in the dialog')

      await waitForDialogText(dialog, message)
      expect(collapsed(rowOf(profileLink('bob.test')))).toContain('In force')

      click(buttonIn(dialog, 'Unban'), 'Unban in the dialog again')
      await waitForRowState('bob.test', 'Ended')
      expect(api.unbanAccount).toHaveBeenCalledTimes(2)
    },
  )

  it('U6: ModerationUnavailable offers Retry, and a successful Retry ends the ban', async () => {
    api.unbanAccount.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'down'),
    )
    await mountPage()

    const dialog = await openUnban('bob.test')
    click(buttonIn(dialog, 'Unban'), 'Unban in the dialog')

    await waitForDialogText(
      dialog,
      'The service is temporarily unavailable. Try again.',
    )
    expect(collapsed(rowOf(profileLink('bob.test')))).toContain('In force')

    click(buttonIn(dialog, 'Retry'), 'Retry in the dialog')
    await waitForRowState('bob.test', 'Ended')
  })

  it('U6: Forbidden says the viewer is no longer a moderator and offers no further confirm', async () => {
    api.unbanAccount.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not a moderator'),
    )
    await mountPage()

    const dialog = await openUnban('bob.test')
    click(buttonIn(dialog, 'Unban'), 'Unban in the dialog')

    await waitForDialogText(
      dialog,
      'You are no longer a moderator of this community.',
    )
    const confirm = buttonIn(dialog, 'Unban')
    expect(confirm === undefined || confirm.matches(':disabled')).toBe(true)
    expect(collapsed(rowOf(profileLink('bob.test')))).toContain('In force')
  })
})

describe('"Ban an account" on the Banned accounts page', () => {
  it('U7: a typed handle resolves, opens the ban modal, and the banned account joins the list', async () => {
    listed = [banA]
    await mountPage()
    await waitForProfileLink('alice.test')

    findAccount('carol.test')

    const dialog = await waitForDialog('Ban from community')
    expect(api.resolveHandle).toHaveBeenCalledWith({ handle: 'carol.test' })
    expect(collapsed(dialog)).toContain('@carol.test')

    click(buttonIn(dialog, 'Ban'), 'Ban in the dialog')

    const row = rowOf(await waitForProfileLink('carol.test'))
    expect(collapsed(row)).toContain('In force')
    expect(api.banAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'did:plc:bannedcarolccccccccccccc',
        community: 'did:plc:modareacommunityabcdefg',
      }),
    )
  })

  it('U7: an unknown handle shows "No account found" and opens no dialog', async () => {
    listed = [banA]
    await mountPage()
    await waitForProfileLink('alice.test')

    findAccount('nobody.test')

    await waitForText('No account found for nobody.test.')
    expect(api.resolveHandle).toHaveBeenCalledWith({ handle: 'nobody.test' })
    expect(dialogs()).toEqual([])
    expect(api.banAccount).not.toHaveBeenCalled()
  })

  it('U7: a typed DID skips resolveHandle and bans that DID', async () => {
    listed = [banA]
    await mountPage()
    await waitForProfileLink('alice.test')

    findAccount('did:plc:bannedcarolccccccccccccc')

    const dialog = await waitForDialog('Ban from community')
    click(buttonIn(dialog, 'Ban'), 'Ban in the dialog')

    await vi.waitFor(() => {
      expect(api.banAccount).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: 'did:plc:bannedcarolccccccccccccc',
          community: 'did:plc:modareacommunityabcdefg',
        }),
      )
    })
    expect(api.resolveHandle).not.toHaveBeenCalled()
  })

  it('U8: SubjectHoldsRole shows the role message and leaves the list unchanged', async () => {
    listed = [banA]
    api.banAccount.mockRejectedValue(
      new XrpcError(400, 'SubjectHoldsRole', 'holds a role'),
    )
    await mountPage()
    await waitForProfileLink('alice.test')

    findAccount('carol.test')
    const dialog = await waitForDialog('Ban from community')
    click(buttonIn(dialog, 'Ban'), 'Ban in the dialog')

    await waitForDialogText(
      dialog,
      '@carol.test holds a role in this community. Remove their role before banning them.',
    )
    expect(profileLink('carol.test')).toBeUndefined()
    expect(collapsed(rowOf(profileLink('alice.test')))).toContain('In force')
  })
})

describe('lost moderator access on the Banned accounts page', () => {
  const FORBIDDEN_LIST =
    "You no longer have access to this community's moderator area."

  function expectForbiddenList(): void {
    expect(collapsed(target)).toContain(FORBIDDEN_LIST)
    expect(inputByLabel('Ban an account')).toBeUndefined()
    expect(buttonIn(target, 'Unban')).toBeUndefined()
    expect(buttonIn(target, 'Next')).toBeUndefined()
  }

  it('U11: an unban Forbidden reloads the list into the access-lost state', async () => {
    api.unbanAccount.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not a moderator'),
    )
    await mountPage()

    const dialog = await openUnban('bob.test')
    api.listBans.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not a moderator'),
    )
    click(buttonIn(dialog, 'Unban'), 'Unban in the dialog')

    await waitForDialogText(
      dialog,
      'You are no longer a moderator of this community.',
    )
    await waitForText(FORBIDDEN_LIST)
    expectForbiddenList()
  })

  it('U11: a "Ban an account" Forbidden reloads the list into the access-lost state', async () => {
    listed = [banA]
    api.banAccount.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not a moderator'),
    )
    await mountPage()
    await waitForProfileLink('alice.test')

    findAccount('carol.test')
    const dialog = await waitForDialog('Ban from community')
    api.listBans.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not a moderator'),
    )
    click(buttonIn(dialog, 'Ban'), 'Ban in the dialog')

    await waitForText(FORBIDDEN_LIST)
    expectForbiddenList()
  })

  it('U11: a Forbidden on the Next page moves to the access-lost state', async () => {
    api.listBans
      .mockResolvedValueOnce({ bans: [banA], cursor: 'c1' })
      .mockRejectedValueOnce(new XrpcError(403, 'Forbidden', 'not a moderator'))
    await mountPage()
    await waitForProfileLink('alice.test')

    click(buttonIn(target, 'Next'), 'Next')

    await waitForText(FORBIDDEN_LIST)
    expectForbiddenList()
    expect(toast).not.toHaveBeenCalled()
  })
})

describe('the unban dialog after browser Back', () => {
  beforeEach(async () => {
    const { SvelteMap } = await import('svelte/reactivity')
    const history: PageState[] = [{}]
    const current = new SvelteMap<'state', PageState>([['state', {}]])
    navigation.read = () => current.get('state') ?? {}
    navigation.push = (next) => {
      history.push(next)
      current.set('state', next)
    }
    navigation.replace = (next) => {
      history[history.length - 1] = next
      current.set('state', next)
    }
    back = () => {
      if (history.length > 1) history.pop()
      current.set('state', history[history.length - 1] ?? {})
      client.flushSync()
    }
  })

  afterEach(() => {
    navigation.read = () => pageState
    navigation.push = (next) => {
      Object.assign(pageState, next)
    }
    navigation.replace = (next) => {
      Object.assign(pageState, next)
    }
  })

  let back: () => void = () => {}

  function deferredUnban(): {
    resolve: () => void
    reject: (error: unknown) => void
  } {
    const settle = {
      resolve: () => {},
      reject: (_error: unknown) => {},
    }
    api.unbanAccount.mockImplementationOnce(
      (input) =>
        new Promise((resolve, reject) => {
          settle.resolve = () => {
            ended.add(input.subject)
            resolve(UNBAN_RESULT)
          }
          settle.reject = reject
        }),
    )
    return settle
  }

  it('U12: a failure that lands after Back closed the dialog shows a toast', async () => {
    const pending = deferredUnban()
    await mountPage()

    const dialog = await openUnban('bob.test')
    click(buttonIn(dialog, 'Unban'), 'Unban in the dialog')
    await vi.waitFor(() => expect(api.unbanAccount).toHaveBeenCalledTimes(1))

    back()
    expect(dialogs()).toEqual([])

    pending.reject(new XrpcError(409, 'IdempotencyConflict', 'key reused'))
    await vi.waitFor(() => {
      client.flushSync()
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'error',
          content:
            'This request conflicted with an earlier one. Confirm again to send it as new.',
        }),
      )
    })
    expect(collapsed(rowOf(profileLink('bob.test')))).toContain('In force')
  })

  it("U12: an unban settling after Back leaves a newer account's dialog open", async () => {
    const pending = deferredUnban()
    await mountPage()

    const first = await openUnban('alice.test')
    click(buttonIn(first, 'Unban'), 'Unban in the dialog')
    await vi.waitFor(() => expect(api.unbanAccount).toHaveBeenCalledTimes(1))

    back()
    expect(dialogs()).toEqual([])

    await openUnban('bob.test')
    pending.resolve()

    await waitForRowState('alice.test', 'Ended')
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'success',
        content: 'Unbanned @alice.test.',
      }),
    )
    client.flushSync()
    expect(
      dialogs().some((dialog) =>
        collapsed(dialog).includes('Unban @bob.test?'),
      ),
    ).toBe(true)
  })
})
