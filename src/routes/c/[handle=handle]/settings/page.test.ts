import { describe, expect, it, vi } from 'vitest'
import { isRedirect } from '@sveltejs/kit'

vi.mock('$env/dynamic/public', () => ({ env: {} }))

import { load } from './+page'

const moderatorParentData = {
  session: {
    authenticated: true,
    activeAccountId: 'account-1',
    account: {
      id: 'account-1',
      did: 'did:plc:viewer',
      handle: 'viewer.test',
    },
  },
  sessionExpired: false,
  community: {
    did: 'did:plc:modarea',
    handle: 'c-modarea.coves.social',
    name: 'modarea',
    viewer: {
      role: 'moderator',
      communityModeration: ['ban-account', 'unban-account'],
    },
  },
}

function makeArgs(
  parentData: object = moderatorParentData,
): Parameters<typeof load>[0] {
  return {
    url: new URL('/c/modarea@coves.social/settings', 'http://localhost'),
    fetch: globalThis.fetch,
    params: { handle: 'modarea@coves.social' },
    route: { id: '/c/[handle=handle]/settings' },
    parent: vi.fn().mockResolvedValue(parentData),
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

describe('community moderator area index load', () => {
  it('U2: redirects to the first tab, Banned accounts', async () => {
    const outcome = await settle(() => load(makeArgs()))

    expect(isRedirect(outcome)).toBe(true)
    expect(outcome).toMatchObject({
      status: expect.any(Number),
      location: '/c/modarea@coves.social/settings/bans',
    })
    const status = isRedirect(outcome) ? outcome.status : 0
    expect(status).toBeGreaterThanOrEqual(300)
    expect(status).toBeLessThan(400)
  })

  it.each<{ label: string; viewer: object }>([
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
  ])('B2: $label stays on the General page', async ({ viewer }) => {
    const parentData = {
      ...moderatorParentData,
      community: { ...moderatorParentData.community, viewer },
    }

    const outcome = await Promise.resolve(load(makeArgs(parentData))).then(
      () => 'resolved',
      (rejection: unknown) => rejection,
    )

    expect(outcome).toBe('resolved')
  })
})
