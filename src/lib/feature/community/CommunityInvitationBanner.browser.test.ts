// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidateAll } from '$app/navigation'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  CommunityViewerInvitation,
  InvitationView,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { feeds } from '$lib/feature/feeds/feed.svelte'
import { mockDefaultTimezone } from '$lib/feature/post/media/bluesky-time.fixture'
import type { DID } from '$lib/types/atproto'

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
    url: new URL('http://localhost/c/c-gardening.local.coves.dev'),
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
  listViewerInvitations: vi.fn<CovesClient['listViewerInvitations']>(),
  acceptInvitation: vi.fn<CovesClient['acceptInvitation']>(),
  declineInvitation: vi.fn<CovesClient['declineInvitation']>(),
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

import CommunityInvitationBannerHost from './CommunityInvitationBannerHost.test.svelte'

const COMMUNITY_DID = 'did:plc:gardening' as DID
const OTHER_COMMUNITY_DID = 'did:plc:cats' as DID
const COMMUNITY_FEED_ROUTE = '/c/[handle=handle]'

const MODERATOR_INVITE = "You're invited to moderate this community."
const OWNER_OFFER = "You're offered ownership of this community."
const OWNER_DETAIL =
  'Accepting makes you the owner. The current owner becomes a moderator.'
const NO_LONGER_OPEN = 'This invitation is no longer open.'
const TEMPORARY = 'The service is temporarily unavailable. Try again.'
const NOT_OPEN = 'This invitation was already answered or replaced.'
const PERMISSION_LOST = 'You no longer have permission to do this.'
const ACTION_FAILED = 'Could not complete this action.'
const STATE_CONFLICT =
  'The moderation state changed. Review it before trying again.'

function viewerInvitation(
  role: CommunityViewerInvitation['role'],
): CommunityViewerInvitation {
  return { id: 'inv-1', role, expiresAt: '2026-12-05T12:00:00.000Z' }
}

function invitationView(
  id: string,
  role: InvitationView['role'],
  community: DID = COMMUNITY_DID,
): InvitationView {
  return {
    id,
    community,
    subject: 'did:plc:viewer' as DID,
    role,
    inviter: 'did:plc:inviter' as DID,
    createdAt: '2026-11-28T12:00:00.000Z',
    expiresAt: '2026-12-05T12:00:00.000Z',
  }
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted:
  | ReturnType<
      typeof client.mount<
        { initial: BannerProps },
        { setProps(next: BannerProps): void }
      >
    >
  | undefined

interface BannerProps {
  community: DID
  invitation?: CommunityViewerInvitation
  marker?: boolean
}

beforeEach(async () => {
  const NoopObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', NoopObserver)
  vi.stubGlobal('IntersectionObserver', NoopObserver)
  Object.assign(Element.prototype, {
    animate: () => ({
      currentTime: 0,
      playState: 'finished',
      effect: null,
      cancel() {},
      set onfinish(callback: (() => void) | null) {
        callback?.()
      },
    }),
    getAnimations: () => [],
  })
  mockDefaultTimezone('UTC')
  for (const method of Object.values(api)) method.mockReset()
  api.listViewerInvitations.mockResolvedValue({
    invitations: [
      {
        invitation: invitationView(
          'inv-other',
          'moderator',
          OTHER_COMMUNITY_DID,
        ),
        rosterVersion: 3,
      },
      { invitation: invitationView('inv-1', 'moderator'), rosterVersion: 7 },
    ],
  })
  api.acceptInvitation.mockResolvedValue({
    community: COMMUNITY_DID,
    subject: 'did:plc:viewer' as DID,
    version: 8,
  })
  api.declineInvitation.mockResolvedValue({ invitation: 'inv-1' })
  toast.mockReset()
  vi.mocked(invalidateAll).mockClear()
  feeds.clear()
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  feeds.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountBanner(props: BannerProps): void {
  mounted = client.mount(CommunityInvitationBannerHost, {
    target,
    props: { initial: props },
    intro: false,
  })
  client.flushSync()
}

function setProps(props: BannerProps): void {
  mounted?.setProps(props)
  client.flushSync()
}

function text(): string {
  return (target.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function button(label: string): HTMLButtonElement | undefined {
  return [...target.querySelectorAll('button')].find(
    (element) =>
      (element.textContent ?? '').replace(/\s+/g, ' ').trim() === label,
  )
}

function press(label: string): void {
  const found = button(label)
  expect(found, `"${label}" button`).toBeDefined()
  found?.click()
  client.flushSync()
}

async function waitForText(expected: string): Promise<void> {
  await vi.waitFor(() => {
    client.flushSync()
    expect(text()).toContain(expected)
  })
}

const answers = [
  { answer: 'Accept', procedure: 'acceptInvitation' },
  { answer: 'Decline', procedure: 'declineInvitation' },
] as const

describe('invitation banner content', () => {
  it('B9: a moderator invitation shows its sentence, expiry date, Accept and Decline', () => {
    mountBanner({
      community: COMMUNITY_DID,
      invitation: viewerInvitation('moderator'),
    })

    expect(text()).toContain(MODERATOR_INVITE)
    expect(text()).toContain('Expires December 5, 2026')
    expect(button('Accept'), 'Accept button').toBeDefined()
    expect(button('Decline'), 'Decline button').toBeDefined()
  })

  it('B9: with no invitation and no marker nothing renders', () => {
    mountBanner({
      community: COMMUNITY_DID,
      invitation: viewerInvitation('moderator'),
    })
    expect(text(), 'precondition: the banner shows').toContain(MODERATOR_INVITE)

    setProps({ community: COMMUNITY_DID })

    expect(text()).toBe('')
    expect(target.querySelectorAll('button')).toHaveLength(0)
  })

  it('B10: an ownership offer shows the owner sentence and what accepting does', () => {
    mountBanner({
      community: COMMUNITY_DID,
      invitation: viewerInvitation('owner'),
    })

    expect(text()).toContain(OWNER_OFFER)
    expect(text()).toContain(OWNER_DETAIL)
    expect(text()).not.toContain(MODERATOR_INVITE)
  })
})

describe('answering the invitation', () => {
  it.each([
    {
      ...answers[0],
      role: 'moderator',
      message: "You're now a moderator of this community.",
    },
    {
      ...answers[0],
      role: 'owner',
      message: "You're now the owner of this community.",
    },
    { ...answers[1], role: 'moderator', message: 'Invitation declined.' },
  ] as const)(
    'B11: $answer on a $role invitation sends $procedure, hides the banner, drops the cached community feed, reloads and toasts',
    async ({ answer, procedure, role, message }) => {
      api.listViewerInvitations.mockResolvedValue({
        invitations: [
          { invitation: invitationView('inv-1', role), rosterVersion: 7 },
        ],
      })
      feeds.set(COMMUNITY_FEED_ROUTE, {} as never)
      mountBanner({
        community: COMMUNITY_DID,
        invitation: viewerInvitation(role),
      })

      press(answer)

      await vi.waitFor(() => {
        client.flushSync()
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({ type: 'success', content: message }),
        )
      })
      expect(api[procedure]).toHaveBeenCalledWith(
        expect.objectContaining({ invitation: 'inv-1' }),
      )
      expect(button('Accept')).toBeUndefined()
      expect(button('Decline')).toBeUndefined()
      expect(text()).not.toContain(
        role === 'owner' ? OWNER_OFFER : MODERATOR_INVITE,
      )
      expect(feeds.has(COMMUNITY_FEED_ROUTE)).toBe(false)
      expect(invalidateAll).toHaveBeenCalled()
    },
  )

  it.each([
    {
      code: 'InvitationNotFound',
      status: 404,
      message: 'This invitation could not be found.',
    },
    {
      code: 'InvitationLapsed',
      status: 400,
      message: 'This invitation has expired.',
    },
    {
      code: 'InvitationNotOpen',
      status: 400,
      message: 'This invitation was already answered or replaced.',
    },
    {
      code: 'InvitationStale',
      status: 400,
      message:
        'This ownership offer was made by someone who is no longer the owner.',
    },
  ])(
    'B12: $code replaces the banner with its own message',
    async ({ code, status, message }) => {
      api.acceptInvitation.mockRejectedValue(
        new XrpcError(status, code, 'secret server text'),
      )
      mountBanner({
        community: COMMUNITY_DID,
        invitation: viewerInvitation('moderator'),
      })

      press('Accept')

      await waitForText(message)
      expect(text()).not.toContain(MODERATOR_INVITE)
      expect(button('Accept')).toBeUndefined()
      expect(button('Decline')).toBeUndefined()
    },
  )

  it('B12: an invitation no longer in the viewer list replaces the banner with the no-longer-open message', async () => {
    api.listViewerInvitations.mockResolvedValue({
      invitations: [
        {
          invitation: invitationView(
            'inv-other',
            'moderator',
            OTHER_COMMUNITY_DID,
          ),
          rosterVersion: 3,
        },
      ],
    })
    mountBanner({
      community: COMMUNITY_DID,
      invitation: viewerInvitation('moderator'),
    })

    press('Accept')

    await waitForText(NO_LONGER_OPEN)
    expect(text()).not.toContain(MODERATOR_INVITE)
    expect(button('Accept')).toBeUndefined()
    expect(button('Decline')).toBeUndefined()
  })

  it.each([
    {
      code: 'InviteeHasRole',
      message: 'You already hold a role in this community.',
    },
    {
      code: 'InviteeNotModerator',
      message:
        'Ownership can only go to a current moderator, and you are no longer one.',
    },
    { code: 'InviteeBanned', message: 'You are banned from this community.' },
  ])(
    'B13: $code shows its own message while the banner stays',
    async ({ code, message }) => {
      api.acceptInvitation.mockRejectedValue(
        new XrpcError(400, code, 'secret server text'),
      )
      mountBanner({
        community: COMMUNITY_DID,
        invitation: viewerInvitation('moderator'),
      })

      press('Accept')

      await waitForText(message)
      expect(text()).toContain(MODERATOR_INVITE)
      expect(button('Accept'), 'Accept button stays').toBeDefined()
      expect(button('Decline'), 'Decline button stays').toBeDefined()
    },
  )

  it('B13: StateConflict shows the state-changed message and Accept stays enabled', async () => {
    api.acceptInvitation.mockRejectedValue(
      new XrpcError(409, 'StateConflict', 'secret server text'),
    )
    mountBanner({
      community: COMMUNITY_DID,
      invitation: viewerInvitation('moderator'),
    })

    press('Accept')

    await waitForText(STATE_CONFLICT)
    expect(text()).toContain(MODERATOR_INVITE)
    const accept = button('Accept')
    expect(accept, 'Accept button stays').toBeDefined()
    expect(accept?.disabled).toBe(false)
  })

  it.each(answers)(
    'B13: ModerationUnavailable offers Retry, and Retry sends the identical $answer input again and succeeds',
    async ({ answer, procedure }) => {
      const other =
        procedure === 'acceptInvitation'
          ? 'declineInvitation'
          : 'acceptInvitation'
      api[procedure].mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'secret server text'),
      )
      mountBanner({
        community: COMMUNITY_DID,
        invitation: viewerInvitation('moderator'),
      })

      press(answer)
      await waitForText(TEMPORARY)
      expect(text()).toContain(MODERATOR_INVITE)
      press('Retry')

      await vi.waitFor(() => {
        client.flushSync()
        expect(button('Accept')).toBeUndefined()
        expect(text()).not.toContain(MODERATOR_INVITE)
      })
      expect(api[other]).not.toHaveBeenCalled()
      const sent = api[procedure].mock.calls.map(([input]) => input)
      expect(sent).toHaveLength(2)
      expect(sent[0]?.invitation).toBe('inv-1')
      expect(sent[1]).toStrictEqual(sent[0])
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'success',
          content:
            answer === 'Accept'
              ? "You're now a moderator of this community."
              : 'Invitation declined.',
        }),
      )
    },
  )

  it('B12: a closed answer drops the cached community feed, and a newer invitation for the community shows the banner again', async () => {
    api.acceptInvitation.mockRejectedValue(
      new XrpcError(400, 'InvitationNotOpen', 'secret server text'),
    )
    feeds.set(COMMUNITY_FEED_ROUTE, {} as never)
    mountBanner({
      community: COMMUNITY_DID,
      invitation: viewerInvitation('moderator'),
    })

    press('Accept')
    await waitForText(NOT_OPEN)
    expect(feeds.has(COMMUNITY_FEED_ROUTE)).toBe(false)

    setProps({ community: COMMUNITY_DID })
    expect(text(), 'the reload drops the invitation').toContain(NOT_OPEN)

    setProps({
      community: COMMUNITY_DID,
      invitation: { ...viewerInvitation('moderator'), id: 'inv-2' },
    })
    expect(text()).not.toContain(NOT_OPEN)
    expect(text()).toContain(MODERATOR_INVITE)
    expect(button('Accept'), 'Accept button').toBeDefined()
    expect(button('Decline'), 'Decline button').toBeDefined()
  })

  it('B13: Forbidden drops Accept and Decline, says the invitation is no longer open, and reloads the community', async () => {
    api.acceptInvitation.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'secret server text'),
    )
    feeds.set(COMMUNITY_FEED_ROUTE, {} as never)
    mountBanner({
      community: COMMUNITY_DID,
      invitation: viewerInvitation('moderator'),
    })

    press('Accept')

    await waitForText(NO_LONGER_OPEN)
    await vi.waitFor(() => {
      expect(invalidateAll).toHaveBeenCalled()
    })
    expect(text()).not.toContain(MODERATOR_INVITE)
    expect(text()).not.toContain(PERMISSION_LOST)
    expect(button('Accept')).toBeUndefined()
    expect(button('Decline')).toBeUndefined()
    expect(feeds.has(COMMUNITY_FEED_ROUTE)).toBe(false)
    expect(api.acceptInvitation).toHaveBeenCalledTimes(1)
  })

  it('B13: an error the submission throws shows the action-failed message and leaves Accept enabled', async () => {
    vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      throw new TypeError('crypto.randomUUID is not a function')
    })
    mountBanner({
      community: COMMUNITY_DID,
      invitation: viewerInvitation('moderator'),
    })

    press('Accept')

    await waitForText(ACTION_FAILED)
    expect(text()).toContain(MODERATOR_INVITE)
    expect(button('Accept')?.disabled).toBe(false)
    expect(button('Decline')?.disabled).toBe(false)
    expect(api.acceptInvitation).not.toHaveBeenCalled()
  })
})

describe('invitation marker', () => {
  it('B14: the marker with no invitation shows the no-longer-open message', () => {
    mountBanner({ community: COMMUNITY_DID, marker: true })

    expect(text()).toContain(NO_LONGER_OPEN)
    expect(button('Accept')).toBeUndefined()
  })

  it('B14: the marker with an invitation shows the banner, not the message', () => {
    mountBanner({
      community: COMMUNITY_DID,
      invitation: viewerInvitation('moderator'),
      marker: true,
    })

    expect(text()).toContain(MODERATOR_INVITE)
    expect(button('Accept'), 'Accept button').toBeDefined()
    expect(text()).not.toContain(NO_LONGER_OPEN)
  })

  it('B14: after answering here the reload drops the invitation without the message, which another community still shows', async () => {
    mountBanner({
      community: COMMUNITY_DID,
      invitation: viewerInvitation('moderator'),
      marker: true,
    })
    press('Accept')
    await vi.waitFor(() => {
      client.flushSync()
      expect(invalidateAll).toHaveBeenCalled()
    })

    setProps({ community: COMMUNITY_DID, marker: true })
    expect(text()).not.toContain(NO_LONGER_OPEN)

    setProps({ community: OTHER_COMMUNITY_DID, marker: true })
    expect(text()).toContain(NO_LONGER_OPEN)
  })
})
