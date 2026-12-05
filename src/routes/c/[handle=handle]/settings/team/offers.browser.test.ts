// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidateAll } from '$app/navigation'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  CommunityInvitationInput,
  CommunityModerationState,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { mockDefaultTimezone } from '$lib/feature/post/media/bluesky-time.fixture'
import {
  COMMUNITY_DID,
  buttonIn,
  collapsed,
  inputByLabel,
  installInstantAnimations,
  profileLookup,
  stubObservers,
} from '../bans/bans.test-helpers'
import {
  ALICE_DID,
  BOB_DID,
  DAVE_DID,
  ERIN_DID,
  TEAM_ROSTER,
  invitationView,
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
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  // Shallow routing keeps the modal markers on the page state.
  pushState: (_url: string, next: PageState) => {
    Object.assign(pageState, next)
  },
  replaceState: (_url: string, next: PageState) => {
    Object.assign(pageState, next)
  },
}))
const api = vi.hoisted(() => ({
  getModerators: vi.fn<CovesClient['getModerators']>(),
  getProfile: vi.fn<CovesClient['getProfile']>(),
  getCommunityState: vi.fn<CovesClient['getCommunityState']>(),
  listInvitations: vi.fn<CovesClient['listInvitations']>(),
  inviteModerator: vi.fn<CovesClient['inviteModerator']>(),
  offerOwnership: vi.fn<CovesClient['offerOwnership']>(),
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

const ANY_ACCOUNT_INPUT = 'Offer ownership to an account'
const OFFER_B_TITLE = 'Offer ownership to @bob.test?'
const OFFER_D_TITLE = 'Offer ownership to dave.test?'

const OWNER_WITH_TRANSFER: TeamViewer = {
  role: 'owner',
  communityModeration: ['grant-role', 'remove-role', 'transfer-ownership'],
}
const OWNER_WITHOUT_TRANSFER: TeamViewer = {
  role: 'owner',
  communityModeration: ['grant-role', 'remove-role'],
}
const NO_ROLE_WITH_TRANSFER: TeamViewer = {
  communityModeration: ['transfer-ownership'],
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

const { profileLinkTo, rowOf, waitForProfileLinkTo } = teamDom({
  target: () => target,
  flush: () => client.flushSync(),
})

beforeEach(async () => {
  stubObservers()
  mockDefaultTimezone('UTC')
  for (const method of Object.values(api)) method.mockReset()
  toast.mockReset()
  vi.mocked(invalidateAll).mockClear()
  pageState.openModals = []
  api.getModerators.mockResolvedValue(TEAM_ROSTER)
  api.getProfile.mockImplementation(profileLookup(teamHandles))
  api.listInvitations.mockResolvedValue({ invitations: [] })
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
  api.inviteModerator.mockResolvedValue({
    invitation: invitationView(DAVE_DID, 'moderator'),
    version: 8,
  })
  api.offerOwnership.mockImplementation((input) =>
    Promise.resolve({
      invitation: invitationView(
        input.subject === 'dave.test' ? DAVE_DID : BOB_DID,
        'owner',
      ),
      version: 8,
    }),
  )
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountPage(viewer: TeamViewer, instanceAdmin = false): void {
  mounted = client.mount(TeamPage, {
    target,
    props: { data: teamPageData(viewer, { instanceAdmin }) },
    intro: false,
  })
  client.flushSync()
}

/** Waits until all three fixture rows (A, B, C) have rendered. */
async function waitForTeam(): Promise<void> {
  await waitForProfileLinkTo('/profile/alice.test')
  await waitForProfileLinkTo('/profile/bob.test')
  await waitForProfileLinkTo('/profile/carol.test')
}

/** The roster row of the account whose profile is `href`. */
async function rowTo(href: string): Promise<HTMLElement | undefined> {
  return rowOf(await waitForProfileLinkTo(href))
}

/** The "Offer ownership" button on the row of `href`, once it renders. */
async function waitForRowOffer(href: string): Promise<HTMLElement> {
  let found: HTMLElement | undefined
  await vi.waitFor(() => {
    client.flushSync()
    found = buttonIn(rowOf(profileLinkTo(href)), 'Offer ownership')
    expect(found, `"Offer ownership" on the row of ${href}`).toBeDefined()
  })
  if (!found) throw new Error(`"Offer ownership" on ${href} not found`)
  return found
}

/** The any-account input, once it has rendered. */
async function waitForAnyAccountInput(): Promise<HTMLInputElement> {
  let found: HTMLInputElement | undefined
  await vi.waitFor(() => {
    client.flushSync()
    found = inputByLabel(ANY_ACCOUNT_INPUT)
    expect(found, `"${ANY_ACCOUNT_INPUT}" input`).toBeDefined()
  })
  if (!found) throw new Error(`"${ANY_ACCOUNT_INPUT}" input not found`)
  return found
}

/** The nearest ancestor of the any-account input that holds its Offer button. */
function anyAccountForm(input: HTMLInputElement): HTMLElement | undefined {
  let current = input.parentElement
  while (current && current !== document.body) {
    if (buttonIn(current, 'Offer')) return current
    current = current.parentElement
  }
  return undefined
}

/** `element`'s collapsed text, leaving out any dialog inside it. */
function textOutsideDialogs(element: HTMLElement | undefined): string {
  if (!element) return ''
  const copy = element.cloneNode(true) as HTMLElement
  for (const dialog of copy.querySelectorAll('[role="dialog"]')) {
    dialog.remove()
  }
  return collapsed(copy)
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

async function dialogButton(
  title: string,
  text: string,
): Promise<HTMLElement | undefined> {
  return buttonIn(await waitForDialog(title), text)
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
}

function click(element: HTMLElement | undefined, name: string): void {
  expect(element, name).toBeDefined()
  element?.click()
  client.flushSync()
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

/** Lets pending promise chains and timers settle. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    client.flushSync()
  }
}

function offerCalls(): CommunityInvitationInput[] {
  return api.offerOwnership.mock.calls.map(([input]) => input)
}

/** Opens the offer dialog from B's row and returns it. */
async function openOfferB(): Promise<HTMLElement> {
  await waitForTeam()
  click(
    await waitForRowOffer('/profile/bob.test'),
    "Offer ownership on B's row",
  )
  return await waitForDialog(OFFER_B_TITLE)
}

async function confirmOfferB(): Promise<void> {
  click(
    await dialogButton(OFFER_B_TITLE, 'Offer ownership'),
    'Offer ownership in the dialog',
  )
}

describe('offering ownership to a moderator', () => {
  it('U4: an owner with transfer-ownership sees Offer ownership on B and C, not on A', async () => {
    mountPage(OWNER_WITH_TRANSFER)
    await waitForTeam()

    await waitForRowOffer('/profile/bob.test')
    await waitForRowOffer('/profile/carol.test')
    expect(
      buttonIn(await rowTo('/profile/alice.test'), 'Offer ownership'),
      "Offer ownership on A's row",
    ).toBeUndefined()
  })

  // Absence guard: passes on the base; guards the transfer-ownership gate.
  it('U4: a viewer without transfer-ownership sees no Offer ownership', async () => {
    mountPage(OWNER_WITHOUT_TRANSFER)
    await waitForTeam()

    expect(
      buttonIn(target, 'Offer ownership'),
      'Offer ownership anywhere',
    ).toBeUndefined()
  })

  it('U4: the dialog explains the transfer and Cancel sends nothing', async () => {
    mountPage(OWNER_WITH_TRANSFER)

    const dialog = await openOfferB()
    const text = collapsed(dialog)
    expect(text).toContain('Ownership transfers to @bob.test when they accept')
    expect(text).toContain('The current owner then becomes a moderator')

    click(buttonIn(dialog, 'Cancel'), 'Cancel')
    await settle()
    expect(api.offerOwnership).not.toHaveBeenCalled()
    expect(api.getCommunityState).not.toHaveBeenCalled()
  })

  it('U4: confirming the offer on B sends it and toasts success', async () => {
    mountPage(OWNER_WITH_TRANSFER)

    click(buttonIn(await openOfferB(), 'Cancel'), 'Cancel the first time')
    await settle()
    click(
      await waitForRowOffer('/profile/bob.test'),
      "Offer ownership on B's row again",
    )
    await confirmOfferB()

    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'success',
          content: 'Offered ownership to @bob.test.',
        }),
      )
    })
    expect(offerCalls()).toHaveLength(1)
    expect(offerCalls()[0]).toEqual(
      expect.objectContaining({
        community: 'did:plc:modareacommunityabcdefg',
        subject: 'did:plc:teammodbobbbbbbbbbbbbbbb',
      }),
    )
  })
})

describe('offering ownership to any account', () => {
  it('U5: an instance admin with transfer-ownership and no role sees the any-account input and the per-moderator offers', async () => {
    mountPage(NO_ROLE_WITH_TRANSFER, true)
    await waitForTeam()

    await waitForAnyAccountInput()
    await waitForRowOffer('/profile/bob.test')
    await waitForRowOffer('/profile/carol.test')
  })

  it('U5: an owner who is not an instance admin sees the per-moderator offers but no any-account input', async () => {
    mountPage(OWNER_WITH_TRANSFER, false)
    await waitForTeam()

    await waitForRowOffer('/profile/bob.test')
    expect(
      inputByLabel(ANY_ACCOUNT_INPUT),
      `"${ANY_ACCOUNT_INPUT}" input`,
    ).toBeUndefined()
  })

  // Absence guards: pass on the base; guard the instanceAdmin and
  // transfer-ownership gates of the any-account input.
  it.each([
    {
      name: 'an instance admin without transfer-ownership',
      viewer: { communityModeration: ['grant-role'] },
      admin: true,
    },
    {
      name: 'a no-role viewer with transfer-ownership who is not an instance admin',
      viewer: NO_ROLE_WITH_TRANSFER,
      admin: false,
    },
  ] as const)(
    'U5: $name sees no any-account input and the roster renders',
    async ({ viewer, admin }) => {
      mountPage(viewer, admin)
      await waitForTeam()

      expect(
        inputByLabel(ANY_ACCOUNT_INPUT),
        `"${ANY_ACCOUNT_INPUT}" input`,
      ).toBeUndefined()
    },
  )

  it('U5: offering to dave.test asks first and sends only on confirm', async () => {
    mountPage(NO_ROLE_WITH_TRANSFER, true)
    await waitForTeam()

    const input = await waitForAnyAccountInput()
    type(input, 'dave.test')
    click(buttonIn(anyAccountForm(input), 'Offer'), 'Offer')

    const dialog = await waitForDialog(OFFER_D_TITLE)
    expect(collapsed(dialog)).toContain(
      'Ownership transfers to dave.test when they accept',
    )
    await settle()
    expect(api.offerOwnership).not.toHaveBeenCalled()

    click(
      await dialogButton(OFFER_D_TITLE, 'Offer ownership'),
      'Offer ownership in the dialog',
    )
    await vi.waitFor(() => {
      expect(offerCalls()).toHaveLength(1)
    })
    expect(offerCalls()[0]).toEqual(
      expect.objectContaining({
        community: 'did:plc:modareacommunityabcdefg',
        subject: 'dave.test',
      }),
    )
  })
})

describe('any-account offer input normalization', () => {
  it('U5: a leading @ is stripped before the handle is offered', async () => {
    mountPage(NO_ROLE_WITH_TRANSFER, true)
    await waitForTeam()

    const input = await waitForAnyAccountInput()
    type(input, '@dave.test')
    click(buttonIn(anyAccountForm(input), 'Offer'), 'Offer')

    click(
      await dialogButton(OFFER_D_TITLE, 'Offer ownership'),
      'Offer ownership in the dialog',
    )
    await vi.waitFor(() => {
      expect(offerCalls()).toHaveLength(1)
    })
    expect(offerCalls()[0]).toEqual(
      expect.objectContaining({ subject: 'dave.test' }),
    )
  })

  it('U7: text that is neither a handle nor a DID shows the not-found message and opens no dialog', async () => {
    mountPage(NO_ROLE_WITH_TRANSFER, true)
    await waitForTeam()

    const input = await waitForAnyAccountInput()
    type(input, 'not a handle')
    click(buttonIn(anyAccountForm(input), 'Offer'), 'Offer')

    await vi.waitFor(() => {
      client.flushSync()
      expect(collapsed(anyAccountForm(input))).toContain(
        'No account has this handle or DID.',
      )
    })
    await settle()
    expect(dialogs()).toEqual([])
    expect(api.offerOwnership).not.toHaveBeenCalled()
  })
})

describe('an instance admin who holds a role', () => {
  it.each([
    { name: 'owner', role: 'owner' },
    { name: 'moderator', role: 'moderator' },
  ] as const)(
    'U6: an admin $name sees the any-account input beside the per-moderator offers',
    async ({ role }) => {
      mountPage(
        {
          role,
          communityModeration: [
            'grant-role',
            'remove-role',
            'transfer-ownership',
          ],
        },
        true,
      )
      await waitForTeam()

      await waitForAnyAccountInput()
      await waitForRowOffer('/profile/bob.test')
    },
  )

  it.each([
    {
      code: 'AccountNotFound',
      message: 'No account has this handle or DID.',
    },
    {
      code: 'InviteeHasRole',
      message: "This account is already the community's owner.",
    },
    {
      code: 'InviteeNotModerator',
      message: 'Ownership can only be offered to a current moderator.',
    },
    {
      code: 'InviteeBanned',
      message: 'This account is banned from this community.',
    },
  ] as const)(
    'U6: $code shows its own message inside the any-account form and nothing more is sent',
    async ({ code, message }) => {
      api.listInvitations.mockResolvedValue({
        invitations: [invitationView(ERIN_DID, 'moderator')],
      })
      api.offerOwnership.mockRejectedValue(new XrpcError(400, code, code))
      mountPage(OWNER_WITH_TRANSFER, true)
      await waitForTeam()

      const input = await waitForAnyAccountInput()
      // The pending list has loaded.
      await waitForProfileLinkTo('/profile/did:plc:teamunresolvederineeeeee')
      type(input, 'dave.test')
      click(buttonIn(anyAccountForm(input), 'Offer'), 'Offer')
      const before = {
        getModerators: api.getModerators.mock.calls.length,
        listInvitations: api.listInvitations.mock.calls.length,
        getCommunityState: api.getCommunityState.mock.calls.length,
      }
      click(
        await dialogButton(OFFER_D_TITLE, 'Offer ownership'),
        'Offer ownership in the dialog',
      )

      await vi.waitFor(() => {
        client.flushSync()
        expect(
          textOutsideDialogs(anyAccountForm(input)),
          'any-account form text outside dialogs',
        ).toContain(message)
      })
      await settle()

      expect(api.offerOwnership).toHaveBeenCalledTimes(1)
      expect(api.inviteModerator).not.toHaveBeenCalled()
      expect(api.getModerators).toHaveBeenCalledTimes(before.getModerators)
      expect(api.listInvitations).toHaveBeenCalledTimes(before.listInvitations)
      // The submission's own state read is the only one.
      expect(api.getCommunityState).toHaveBeenCalledTimes(
        before.getCommunityState + 1,
      )
      expect(profileLinkTo('/profile/dave.test'), "D's row").toBeUndefined()
    },
  )
})

describe('offer dialog errors', () => {
  it("U7: InviteeHasRole says the account is already the community's owner", async () => {
    api.offerOwnership.mockRejectedValue(
      new XrpcError(400, 'InviteeHasRole', 'already owner'),
    )
    mountPage(OWNER_WITH_TRANSFER)

    await openOfferB()
    await confirmOfferB()

    await waitForMessage("This account is already the community's owner.")
  })

  it('U8: StateConflict keeps the dialog open, renders the re-read roster, and sends again only on a new confirm', async () => {
    api.getModerators
      .mockResolvedValueOnce(TEAM_ROSTER)
      .mockResolvedValue(roster(ALICE_DID, [BOB_DID, DAVE_DID]))
    api.offerOwnership.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'version moved'),
    )
    mountPage(OWNER_WITH_TRANSFER)

    await openOfferB()
    await confirmOfferB()

    await waitForMessage(
      'The moderation state changed. Review it before trying again.',
    )
    await waitForProfileLinkTo('/profile/dave.test')
    await vi.waitFor(() => {
      client.flushSync()
      expect(profileLinkTo('/profile/carol.test'), 'C after re-read').toBe(
        undefined,
      )
    })
    expect(profileLinkTo('/profile/alice.test')).toBeDefined()
    await waitForDialog(OFFER_B_TITLE)
    await settle()
    expect(offerCalls()).toHaveLength(1)

    await confirmOfferB()
    await vi.waitFor(() => {
      expect(offerCalls()).toHaveLength(2)
    })
    expect(offerCalls()[1]).toEqual(
      expect.objectContaining({
        community: 'did:plc:modareacommunityabcdefg',
        subject: 'did:plc:teammodbobbbbbbbbbbbbbbb',
      }),
    )
  })

  it('U8: IdempotencyConflict keeps the dialog open and confirming again sends a new key', async () => {
    api.offerOwnership.mockRejectedValueOnce(
      new XrpcError(409, 'IdempotencyConflict', 'key reused'),
    )
    mountPage(OWNER_WITH_TRANSFER)

    await openOfferB()
    await confirmOfferB()

    await waitForMessage(
      'This request conflicted with an earlier one. Confirm again to send it as new.',
    )
    await waitForDialog(OFFER_B_TITLE)
    await settle()
    expect(offerCalls()).toHaveLength(1)

    await confirmOfferB()
    await vi.waitFor(() => {
      expect(offerCalls()).toHaveLength(2)
    })
    const [first, second] = offerCalls()
    expect(first?.idempotencyKey).toBeDefined()
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey)
  })

  it('U8: ModerationUnavailable offers Retry, which sends the same call', async () => {
    api.offerOwnership.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'down'),
    )
    mountPage(OWNER_WITH_TRANSFER)

    await openOfferB()
    await confirmOfferB()

    await waitForMessage('The service is temporarily unavailable. Try again.')
    click(buttonIn(document.body, 'Retry'), 'Retry')

    await vi.waitFor(() => {
      expect(offerCalls()).toHaveLength(2)
    })
    const [first, second] = offerCalls()
    expect(first).toBeDefined()
    expect(second).toEqual(first)
  })

  it('U8: Forbidden says the viewer is no longer a moderator and invalidates the page data', async () => {
    api.offerOwnership.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not a moderator'),
    )
    mountPage(OWNER_WITH_TRANSFER)

    await openOfferB()
    await confirmOfferB()

    await waitForMessage('You are no longer a moderator of this community.')
    await vi.waitFor(() => {
      expect(invalidateAll).toHaveBeenCalled()
    })
  })

  it('U8: RateLimitExceeded says there were too many requests', async () => {
    api.offerOwnership.mockRejectedValueOnce(
      new XrpcError(429, 'RateLimitExceeded', 'slow down'),
    )
    mountPage(OWNER_WITH_TRANSFER)

    await openOfferB()
    await confirmOfferB()

    await waitForMessage('Too many requests. Try again later.')
  })
})
