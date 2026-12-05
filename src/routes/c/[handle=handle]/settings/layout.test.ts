import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CommunityViewDetailed,
  CommunityViewerState,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'

const mockCovesMethods = vi.hoisted(() => ({
  getCommunity: vi.fn(),
}))

vi.mock('$lib/api/client.svelte', () => ({ coves: () => mockCovesMethods }))
vi.mock('$env/dynamic/public', () => ({ env: {} }))

import { load } from './+layout'

const signedInSession = {
  authenticated: true,
  activeAccountId: 'account-1',
  account: {
    id: 'account-1',
    did: 'did:plc:viewer',
    handle: 'viewer.test',
  },
}

function community(viewer: CommunityViewerState): CommunityViewDetailed {
  return {
    did: 'did:plc:modarea' as DID,
    handle: 'c-modarea.coves.social' as Handle,
    name: 'modarea',
    subscriberCount: 4,
    memberCount: 4,
    postCount: 9,
    createdAt: '2026-10-01T00:00:00.000Z',
    allowExternalDiscovery: true,
    viewer,
  }
}

function makeArgs(): Parameters<typeof load>[0] {
  return {
    url: new URL('/c/modarea@coves.social/settings/bans', 'http://localhost'),
    fetch: globalThis.fetch,
    params: { handle: 'modarea@coves.social' },
    route: { id: '/c/[handle=handle]/settings/bans' },
    parent: vi
      .fn()
      .mockResolvedValue({ session: signedInSession, sessionExpired: false }),
    depends: vi.fn(),
    untrack: <T>(callback: () => T) => callback(),
  } as unknown as Parameters<typeof load>[0]
}

async function settle(run: () => unknown): Promise<unknown> {
  try {
    return await run()
  } catch (error: unknown) {
    return error
  }
}

beforeEach(() => {
  mockCovesMethods.getCommunity.mockReset()
})

describe('community moderator area layout load', () => {
  it.each<{ label: string; viewer: CommunityViewerState }>([
    {
      label: 'no role but ban and unban actions (an admin acting)',
      viewer: { communityModeration: ['ban-account', 'unban-account'] },
    },
    {
      label: 'no role and only grant-role',
      viewer: { communityModeration: ['grant-role'] },
    },
  ])('U1: a viewer with $label gets the community', async ({ viewer }) => {
    mockCovesMethods.getCommunity.mockResolvedValue(community(viewer))

    const data = await settle(() => load(makeArgs()))

    expect(data).toMatchObject({
      community: {
        did: 'did:plc:modarea',
        handle: 'c-modarea.coves.social',
      },
    })
  })

  it.each<{ label: string; viewer: CommunityViewerState }>([
    {
      label: 'the owner',
      viewer: {
        role: 'owner',
        communityModeration: [
          'ban-account',
          'unban-account',
          'grant-role',
          'remove-role',
        ],
      },
    },
    {
      label: 'an admin with no role',
      viewer: {
        communityModeration: ['ban-account', 'unban-account', 'grant-role'],
      },
    },
  ])('B1: $label gets the General tab first and the Reports tab last', async ({ viewer }) => {
    mockCovesMethods.getCommunity.mockResolvedValue(community(viewer))

    const data = await settle(() => load(makeArgs()))

    expect(data).toMatchObject({
      tabs: [
        {
          href: '/c/modarea@coves.social/settings',
          labelKey: 'routes.community.settings.general',
        },
        {
          href: '/c/modarea@coves.social/settings/bans',
          labelKey: 'routes.community.settings.bans',
        },
        {
          href: '/c/modarea@coves.social/settings/team',
          labelKey: 'routes.community.settings.team',
        },
        {
          href: '/c/modarea@coves.social/settings/reports',
          labelKey: 'routes.community.settings.reports',
        },
      ],
    })
  })

  it('B1: a moderator without grant-role gets no General tab and the Reports tab last', async () => {
    mockCovesMethods.getCommunity.mockResolvedValue(
      community({
        role: 'moderator',
        communityModeration: ['ban-account', 'unban-account'],
      }),
    )

    const data = await settle(() => load(makeArgs()))

    expect(data).toMatchObject({
      tabs: [
        {
          href: '/c/modarea@coves.social/settings/bans',
          labelKey: 'routes.community.settings.bans',
        },
        {
          href: '/c/modarea@coves.social/settings/team',
          labelKey: 'routes.community.settings.team',
        },
        {
          href: '/c/modarea@coves.social/settings/reports',
          labelKey: 'routes.community.settings.reports',
        },
      ],
    })
  })
})
