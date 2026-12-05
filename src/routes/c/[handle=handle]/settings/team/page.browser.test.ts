// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { DID } from '$lib/types/atproto'
import {
  buttonIn,
  collapsed,
  control,
  installInstantAnimations,
  profileLookup,
  stubObservers,
} from '../bans/bans.test-helpers'
import {
  ALICE_DID,
  BOB_DID,
  CAROL_DID,
  TEAM_ROSTER,
  roster,
  teamDom,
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
// Listing the team reads the roster and names it; nothing else.
const api = vi.hoisted(() => ({
  getModerators: vi.fn<CovesClient['getModerators']>(),
  getProfile: vi.fn<CovesClient['getProfile']>(),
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

import TeamPage from './+page.svelte'

installInstantAnimations()

// C's lookup fails, so its row shows the DID.
const handles: Partial<Record<DID, string>> = {
  [ALICE_DID]: 'alice.test',
  [BOB_DID]: 'bob.test',
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

const { profileLinks, hrefOf, rowOf, waitForProfileLinkTo, waitForText } =
  teamDom({
    target: () => target,
    flush: () => client.flushSync(),
  })

beforeEach(async () => {
  stubObservers()
  for (const method of Object.values(api)) method.mockReset()
  api.getModerators.mockResolvedValue(TEAM_ROSTER)
  api.getProfile.mockImplementation(profileLookup(handles))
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

function mountPage(viewer: TeamViewer): void {
  mounted = client.mount(TeamPage, {
    target,
    props: { data: teamPageData(viewer) },
  })
  client.flushSync()
}

const OWNER_WITH_REMOVE = {
  role: 'owner',
  communityModeration: ['grant-role', 'remove-role', 'transfer-ownership'],
} as const

/** Waits until all three fixture rows (A, B, C) have rendered. */
async function waitForTeam(): Promise<void> {
  await waitForProfileLinkTo('/profile/alice.test')
  await waitForProfileLinkTo('/profile/bob.test')
  await waitForProfileLinkTo('/profile/did:plc:teammodcarolcccccccccccc')
}

describe('team roster', () => {
  it('U1: lists owner A then moderators B and C with roles, names and profile links', async () => {
    mountPage(OWNER_WITH_REMOVE)

    const linkA = await waitForProfileLinkTo('/profile/alice.test')
    const linkB = await waitForProfileLinkTo('/profile/bob.test')
    const linkC = await waitForProfileLinkTo(
      '/profile/did:plc:teammodcarolcccccccccccc',
    )
    expect(api.getModerators).toHaveBeenCalledWith({
      community: 'did:plc:modareacommunityabcdefg',
    })

    expect(profileLinks().map(hrefOf)).toEqual([
      '/profile/alice.test',
      '/profile/bob.test',
      '/profile/did:plc:teammodcarolcccccccccccc',
    ])
    expect(collapsed(linkA)).toContain('alice.test')
    expect(collapsed(linkB)).toContain('bob.test')
    expect(collapsed(linkC)).toContain('did:plc:teammodcarolcccccccccccc')

    const rowA = rowOf(linkA)
    const rowB = rowOf(linkB)
    const rowC = rowOf(linkC)
    expect(collapsed(rowA)).toContain('Owner')
    expect(collapsed(rowA)).not.toContain('Moderator')
    expect(collapsed(rowB)).toContain('Moderator')
    expect(collapsed(rowB)).not.toContain('Owner')
    expect(collapsed(rowC)).toContain('Moderator')
    expect(collapsed(rowC)).not.toContain('Owner')
    expect(collapsed(rowB)).not.toContain('alice.test')
    expect(collapsed(rowC)).not.toContain('bob.test')
  })

  it('U2: a roster with no owner shows the ownerless notice', async () => {
    api.getModerators.mockResolvedValue(roster(undefined, [BOB_DID, CAROL_DID]))
    mountPage(OWNER_WITH_REMOVE)

    await waitForText(
      'This community has no owner. An instance admin must assign one.',
    )
    await waitForProfileLinkTo('/profile/bob.test')
    expect(collapsed(target)).not.toContain('The team could not load.')
  })

  it.each([
    [
      'ModerationUnavailable',
      new XrpcError(503, 'ModerationUnavailable', 'down'),
    ],
    ['TypeError', new TypeError('Failed to fetch')],
  ])(
    'U2: a failed roster read (%s) shows the load error and Retry re-reads the roster',
    async (_name, failure) => {
      api.getModerators.mockRejectedValueOnce(failure)
      mountPage(OWNER_WITH_REMOVE)

      await waitForText('The team could not load.')
      expect(collapsed(target)).not.toContain(
        'This community has no owner. An instance admin must assign one.',
      )

      const retry = control('Retry')
      expect(retry, 'Retry button').toBeDefined()
      retry?.click()
      client.flushSync()

      await waitForTeam()
      expect(collapsed(target)).not.toContain('The team could not load.')
      expect(collapsed(target)).not.toContain(
        'This community has no owner. An instance admin must assign one.',
      )
    },
  )
})

describe('Remove visibility', () => {
  it.each([
    {
      viewerKind: 'owner with remove-role',
      viewer: OWNER_WITH_REMOVE,
    },
    {
      viewerKind: 'instance admin (no role) with remove-role',
      viewer: { communityModeration: ['remove-role'] },
    },
  ] as const)(
    'U3: $viewerKind sees Remove on the moderators B and C, not on owner A',
    async ({ viewer }) => {
      mountPage(viewer)
      await waitForTeam()

      const rowA = rowOf(await waitForProfileLinkTo('/profile/alice.test'))
      const rowB = rowOf(await waitForProfileLinkTo('/profile/bob.test'))
      const rowC = rowOf(
        await waitForProfileLinkTo('/profile/did:plc:teammodcarolcccccccccccc'),
      )
      expect(buttonIn(rowB, 'Remove'), 'Remove on B').toBeDefined()
      expect(buttonIn(rowC, 'Remove'), 'Remove on C').toBeDefined()
      expect(rowA, "owner A's row").toBeDefined()
      expect(buttonIn(rowA, 'Remove'), 'Remove on A').toBeUndefined()
    },
  )

  it.each([
    {
      viewerKind: 'owner without remove-role',
      viewer: {
        role: 'owner',
        communityModeration: ['ban-account', 'unban-account'],
      },
    },
    {
      viewerKind: 'moderator with only ban/unban tokens',
      viewer: {
        role: 'moderator',
        communityModeration: ['ban-account', 'unban-account'],
      },
    },
  ] as const)('U3: $viewerKind sees no Remove anywhere', async ({ viewer }) => {
    mountPage(viewer)
    await waitForTeam()

    expect(control('Remove'), 'a Remove control').toBeUndefined()
  })
})

describe('Resign visibility', () => {
  it('U5: a moderator sees Resign', async () => {
    mountPage({
      role: 'moderator',
      communityModeration: ['ban-account', 'unban-account'],
    })
    await waitForTeam()

    expect(control('Resign'), 'Resign control').toBeDefined()
  })

  it.each([
    { viewerKind: 'owner', viewer: OWNER_WITH_REMOVE },
    {
      viewerKind: 'instance admin (no role) with remove-role',
      viewer: { communityModeration: ['remove-role'] },
    },
  ] as const)('U5: $viewerKind sees no Resign', async ({ viewer }) => {
    mountPage(viewer)
    await waitForTeam()

    expect(control('Resign'), 'a Resign control').toBeUndefined()
  })
})
