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
  CAROL_DID,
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
vi.mock('$app/state', () => ({
  page: {
    state: {},
    url: new URL('http://localhost/c/c-modarea.coves.social/settings/team'),
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}))
const api = vi.hoisted(() => ({
  getModerators: vi.fn<CovesClient['getModerators']>(),
  getProfile: vi.fn<CovesClient['getProfile']>(),
  getCommunityState: vi.fn<CovesClient['getCommunityState']>(),
  listInvitations: vi.fn<CovesClient['listInvitations']>(),
  inviteModerator: vi.fn<CovesClient['inviteModerator']>(),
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

const INVITE_INPUT = 'Handle or DID'

const OWNER_WITH_GRANT: TeamViewer = {
  role: 'owner',
  communityModeration: ['grant-role', 'remove-role', 'transfer-ownership'],
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

const {
  hrefOf,
  profileLinkTo,
  profileLinks,
  rowOf,
  waitForProfileLinkTo,
  waitForText,
} = teamDom({
  target: () => target,
  flush: () => client.flushSync(),
})

beforeEach(async () => {
  stubObservers()
  mockDefaultTimezone('UTC')
  for (const method of Object.values(api)) method.mockReset()
  toast.mockReset()
  vi.mocked(invalidateAll).mockClear()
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

/** The "Handle or DID" input, once the invite form has rendered. */
async function waitForInviteInput(): Promise<HTMLInputElement> {
  let found: HTMLInputElement | undefined
  await vi.waitFor(() => {
    client.flushSync()
    found = inputByLabel(INVITE_INPUT)
    expect(found, `"${INVITE_INPUT}" input`).toBeDefined()
  })
  if (!found) throw new Error(`"${INVITE_INPUT}" input not found`)
  return found
}

/** The nearest ancestor of the invite input that also holds the Invite button. */
function inviteForm(input: HTMLInputElement): HTMLElement | undefined {
  let current = input.parentElement
  while (current && current !== document.body) {
    if (buttonIn(current, 'Invite')) return current
    current = current.parentElement
  }
  return undefined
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

/** Types `subject` into the invite form and presses Invite. */
async function invite(subject: string): Promise<HTMLInputElement> {
  await waitForTeam()
  const input = await waitForInviteInput()
  type(input, subject)
  click(buttonIn(inviteForm(input), 'Invite'), 'Invite')
  return input
}

/** `message` shows on the page, or went out as a toast. */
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

function inviteCalls(): CommunityInvitationInput[] {
  return api.inviteModerator.mock.calls.map(([input]) => input)
}

describe('invite form visibility', () => {
  it.each([
    {
      name: 'an owner with grant-role',
      viewer: OWNER_WITH_GRANT,
      admin: false,
    },
    {
      name: 'an instance admin with no role and grant-role',
      viewer: { communityModeration: ['grant-role'] },
      admin: true,
    },
  ] as const)(
    'U1: $name sees the invite form and the pending invitations',
    async ({ viewer, admin }) => {
      mountPage(viewer, admin)
      await waitForTeam()

      const input = await waitForInviteInput()
      expect(
        buttonIn(inviteForm(input), 'Invite'),
        'Invite button',
      ).toBeDefined()
      expect(collapsed(target)).toContain('Pending invitations')
      expect(api.listInvitations).toHaveBeenCalledWith({
        community: 'did:plc:modareacommunityabcdefg',
      })
    },
  )

  it.each([
    {
      name: 'an owner without grant-role',
      viewer: {
        role: 'owner',
        communityModeration: ['remove-role', 'transfer-ownership'],
      },
    },
    {
      name: 'a moderator with only ban and unban',
      viewer: {
        role: 'moderator',
        communityModeration: ['ban-account', 'unban-account'],
      },
    },
  ] as const)(
    'U1: $name sees no invite form and no pending invitations',
    async ({ viewer }) => {
      mountPage(viewer)
      await waitForTeam()

      expect(
        inputByLabel(INVITE_INPUT),
        `"${INVITE_INPUT}" input`,
      ).toBeUndefined()
      expect(buttonIn(target, 'Invite'), 'Invite button').toBeUndefined()
      expect(collapsed(target)).not.toContain('Pending invitations')
      expect(api.listInvitations).not.toHaveBeenCalled()
    },
  )
})

describe('pending invitations', () => {
  it('U2: lists each invitation with its invitee, role and expiry', async () => {
    api.listInvitations.mockResolvedValue({
      invitations: [
        invitationView(DAVE_DID, 'moderator', {
          expiresAt: '2026-12-05T12:00:00.000Z',
        }),
        invitationView(ERIN_DID, 'owner', {
          expiresAt: '2026-12-09T12:00:00.000Z',
        }),
      ],
    })
    mountPage(OWNER_WITH_GRANT)
    await waitForTeam()

    const rowD = rowOf(await waitForProfileLinkTo('/profile/dave.test'))
    const textD = collapsed(rowD)
    expect(textD).toContain('@dave.test')
    expect(textD).toContain('Moderator')
    expect(textD).toContain('Expires December 5, 2026')
    expect(textD).not.toContain('Expires December 9, 2026')

    const rowE = rowOf(
      await waitForProfileLinkTo('/profile/did:plc:teamunresolvederineeeeee'),
    )
    const textE = collapsed(rowE)
    expect(textE).toContain('did:plc:teamunresolvederineeeeee')
    expect(textE).toContain('Owner')
    expect(textE).toContain('Expires December 9, 2026')
    expect(textE).not.toContain('@dave.test')
  })
})

describe('inviting a moderator', () => {
  it('U3: inviting dave.test sends it, adds the pending row and clears the input', async () => {
    mountPage(OWNER_WITH_GRANT)

    const input = await invite('dave.test')

    const rowD = rowOf(await waitForProfileLinkTo('/profile/dave.test'))
    expect(api.inviteModerator).toHaveBeenCalledWith(
      expect.objectContaining({
        community: 'did:plc:modareacommunityabcdefg',
        subject: 'dave.test',
      }),
    )
    const textD = collapsed(rowD)
    expect(textD).toContain('@dave.test')
    expect(textD).toContain('Moderator')
    expect(textD).toContain('Expires December 5, 2026')
    expect(input.value).toBe('')
  })

  it('U3: a typed DID is sent unchanged as the subject', async () => {
    mountPage(OWNER_WITH_GRANT)

    await invite('did:plc:teammoddaveddddddddddddd')

    await vi.waitFor(() => {
      expect(api.inviteModerator).toHaveBeenCalledWith(
        expect.objectContaining({
          community: 'did:plc:modareacommunityabcdefg',
          subject: 'did:plc:teammoddaveddddddddddddd',
        }),
      )
    })
  })
})

describe('invite input normalization', () => {
  it('U3: a leading @ is stripped before the handle is sent', async () => {
    mountPage(OWNER_WITH_GRANT)

    await invite('@dave.test')

    await vi.waitFor(() => {
      expect(api.inviteModerator).toHaveBeenCalledWith(
        expect.objectContaining({ subject: 'dave.test' }),
      )
    })
  })

  it('U7: text that is neither a handle nor a DID shows the not-found message and sends nothing', async () => {
    mountPage(OWNER_WITH_GRANT)

    const input = await invite('not a handle')

    await vi.waitFor(() => {
      client.flushSync()
      expect(collapsed(inviteForm(input))).toContain(
        'No account has this handle or DID.',
      )
    })
    expect(api.inviteModerator).not.toHaveBeenCalled()
  })

  it('U8: RateLimitExceeded says there were too many requests', async () => {
    api.inviteModerator.mockRejectedValueOnce(
      new XrpcError(429, 'RateLimitExceeded', 'slow down'),
    )
    mountPage(OWNER_WITH_GRANT)

    await invite('dave.test')

    await waitForMessage('Too many requests. Try again later.')
  })
})

describe('re-inviting and list failures', () => {
  it('U3: inviting an account that is already pending replaces its row with the new invitation, first', async () => {
    api.listInvitations.mockResolvedValue({
      invitations: [
        invitationView(ERIN_DID, 'moderator', {
          id: 'invitation-erin',
          expiresAt: '2026-12-09T12:00:00.000Z',
        }),
        invitationView(DAVE_DID, 'moderator', {
          id: 'invitation-dave-first',
          expiresAt: '2026-12-05T12:00:00.000Z',
        }),
      ],
    })
    api.inviteModerator.mockResolvedValue({
      invitation: invitationView(DAVE_DID, 'moderator', {
        id: 'invitation-dave-second',
        expiresAt: '2026-12-12T12:00:00.000Z',
      }),
      version: 8,
    })
    mountPage(OWNER_WITH_GRANT)
    await waitForProfileLinkTo('/profile/dave.test')

    await invite('dave.test')

    await vi.waitFor(() => {
      client.flushSync()
      expect(collapsed(target)).toContain('Expires December 12, 2026')
    })
    const daveLinks = profileLinks().filter(
      (anchor) => hrefOf(anchor) === '/profile/dave.test',
    )
    expect(daveLinks, "D's pending rows").toHaveLength(1)
    expect(collapsed(target)).not.toContain('Expires December 5, 2026')
    const pending = profileLinks()
      .map(hrefOf)
      .filter(
        (href) =>
          href === '/profile/dave.test' ||
          href === '/profile/did:plc:teamunresolvederineeeeee',
      )
    expect(pending, 'pending order').toEqual([
      '/profile/dave.test',
      '/profile/did:plc:teamunresolvederineeeeee',
    ])
  })

  it('U3: a sent invitation stays visible when the pending list cannot be read', async () => {
    api.listInvitations.mockRejectedValue(
      new XrpcError(503, 'ModerationUnavailable', 'down'),
    )
    mountPage(OWNER_WITH_GRANT)
    await waitForText('Pending invitations could not load.')

    await invite('dave.test')

    await waitForMessage('Invited dave.test to moderate.')
    await vi.waitFor(() => {
      expect(api.listInvitations.mock.calls.length).toBeGreaterThan(1)
    })
    // Let the second list read settle before checking.
    await new Promise((resolve) => setTimeout(resolve, 0))
    client.flushSync()
    const rowD = rowOf(await waitForProfileLinkTo('/profile/dave.test'))
    expect(collapsed(rowD)).toContain('Expires December 5, 2026')
    expect(collapsed(target)).toContain('Pending invitations could not load.')
  })
})

describe('invitee errors on the invite form', () => {
  it.each([
    {
      status: 404,
      code: 'AccountNotFound',
      message: 'No account has this handle or DID.',
    },
    {
      status: 400,
      code: 'InviteeHasRole',
      message: 'This account already holds a role in this community.',
    },
    {
      status: 400,
      code: 'InviteeBanned',
      message: 'This account is banned from this community.',
    },
  ] as const)(
    'U7: $code shows its message inside the invite form and adds no row',
    async ({ status, code, message }) => {
      api.inviteModerator.mockRejectedValue(
        new XrpcError(status, code, 'invitee error'),
      )
      mountPage(OWNER_WITH_GRANT)

      const input = await invite('dave.test')

      await vi.waitFor(() => {
        client.flushSync()
        expect(
          collapsed(inviteForm(input)),
          'invite form container text',
        ).toContain(message)
      })
      expect(profileLinkTo('/profile/dave.test'), "D's row").toBeUndefined()
    },
  )
})

describe('invite retry rules', () => {
  it('U8: StateConflict shows its message, renders the re-read roster, and sends again only on a new Invite', async () => {
    api.getModerators
      .mockResolvedValueOnce(TEAM_ROSTER)
      .mockResolvedValue(roster(ALICE_DID, [CAROL_DID]))
    api.inviteModerator.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'version moved'),
    )
    mountPage(OWNER_WITH_GRANT)

    const input = await invite('dave.test')

    await waitForMessage(
      'The moderation state changed. Review it before trying again.',
    )
    await vi.waitFor(() => {
      client.flushSync()
      expect(profileLinkTo('/profile/bob.test'), 'B after re-read').toBe(
        undefined,
      )
    })
    expect(profileLinkTo('/profile/alice.test')).toBeDefined()
    expect(profileLinkTo('/profile/carol.test')).toBeDefined()
    expect(inviteCalls()).toHaveLength(1)

    click(buttonIn(inviteForm(input), 'Invite'), 'Invite again')
    await vi.waitFor(() => {
      expect(inviteCalls()).toHaveLength(2)
    })
    expect(inviteCalls()[1]).toEqual(
      expect.objectContaining({
        community: 'did:plc:modareacommunityabcdefg',
        subject: 'dave.test',
      }),
    )
  })

  it('U8: IdempotencyConflict shows its message and pressing Invite again sends a new key', async () => {
    api.inviteModerator.mockRejectedValueOnce(
      new XrpcError(409, 'IdempotencyConflict', 'key reused'),
    )
    mountPage(OWNER_WITH_GRANT)

    const input = await invite('dave.test')

    await waitForMessage(
      'This request conflicted with an earlier one. Confirm again to send it as new.',
    )
    click(buttonIn(inviteForm(input), 'Invite'), 'Invite again')

    await vi.waitFor(() => {
      expect(inviteCalls()).toHaveLength(2)
    })
    const [first, second] = inviteCalls()
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey)
  })

  it('U8: ModerationUnavailable offers Retry, which sends the same call', async () => {
    api.inviteModerator.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'down'),
    )
    mountPage(OWNER_WITH_GRANT)

    await invite('dave.test')

    await waitForMessage('The service is temporarily unavailable. Try again.')
    click(buttonIn(document.body, 'Retry'), 'Retry')

    await vi.waitFor(() => {
      expect(inviteCalls()).toHaveLength(2)
    })
    const [first, second] = inviteCalls()
    expect(first).toBeDefined()
    expect(second).toEqual(first)
  })

  it('U8: after a retryable failure the input is locked, and Cancel clears the error so a new Invite sends the new account under a new key', async () => {
    api.inviteModerator.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'down'),
    )
    mountPage(OWNER_WITH_GRANT)

    const input = await invite('dave.test')

    await waitForMessage('The service is temporarily unavailable. Try again.')
    expect(
      input.readOnly || input.disabled,
      'input locked while Retry is offered',
    ).toBe(true)

    click(buttonIn(inviteForm(input), 'Cancel'), 'Cancel')
    expect(buttonIn(inviteForm(input), 'Retry'), 'Retry after Cancel').toBe(
      undefined,
    )
    expect(collapsed(inviteForm(input))).not.toContain(
      'The service is temporarily unavailable.',
    )
    expect(input.readOnly || input.disabled, 'input after Cancel').toBe(false)

    type(input, 'carol.test')
    click(buttonIn(inviteForm(input), 'Invite'), 'Invite after Cancel')
    await vi.waitFor(() => {
      expect(inviteCalls()).toHaveLength(2)
    })
    const [first, second] = inviteCalls()
    expect(second?.subject).toBe('carol.test')
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey)
  })

  it('U8: Forbidden says the viewer is no longer a moderator and invalidates the page data', async () => {
    api.inviteModerator.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not a moderator'),
    )
    mountPage(OWNER_WITH_GRANT)

    await invite('dave.test')

    await waitForMessage('You are no longer a moderator of this community.')
    await vi.waitFor(() => {
      expect(invalidateAll).toHaveBeenCalled()
    })
  })
})
