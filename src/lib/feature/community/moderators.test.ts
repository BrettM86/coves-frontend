import { describe, expect, it, vi } from 'vitest'
import { render } from 'svelte/server'
import { JSDOM } from 'jsdom'
import type {
  CommunityModeratorsOutput,
  CommunityView,
  GetModeratorsParams,
  GetProfileParams,
  ProfileViewDetailed,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { DID, Handle } from '$lib/types/atproto'
import CommunityModerators from './CommunityModerators.svelte'
import { loadCommunityModerators } from './moderators'

vi.mock('$env/dynamic/public', () => ({ env: {} }))

const community: CommunityView = {
  did: 'did:plc:roster' as DID,
  handle: 'roster.local.coves.dev' as Handle,
  name: 'roster',
  subscriberCount: 12,
  memberCount: 3,
  postCount: 40,
}

const roster: CommunityModeratorsOutput = {
  community: 'did:plc:roster' as DID,
  owner: {
    subject: 'did:plc:alice' as DID,
    role: 'owner',
    createdAt: '2026-10-01T00:00:00.000Z',
  },
  moderators: [
    {
      subject: 'did:plc:bob' as DID,
      role: 'moderator',
      createdAt: '2026-10-02T00:00:00.000Z',
    },
    {
      subject: 'did:plc:charlie' as DID,
      role: 'moderator',
      createdAt: '2026-10-03T00:00:00.000Z',
    },
  ],
}

const profiles: Record<string, ProfileViewDetailed> = {
  'did:plc:alice': {
    did: 'did:plc:alice' as DID,
    handle: 'alice.local.coves.dev' as Handle,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  'did:plc:bob': {
    did: 'did:plc:bob' as DID,
    handle: 'bob.local.coves.dev' as Handle,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
}

const api = {
  getModerators: (_params: GetModeratorsParams) => Promise.resolve(roster),
  getProfile: ({ actor }: GetProfileParams) => {
    const found = profiles[actor]
    return found
      ? Promise.resolve(found)
      : Promise.reject(new XrpcError(404, 'NotFound', 'profile not found'))
  },
}

function visibleText(element: Element): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

describe('loadCommunityModerators with a failed name lookup', () => {
  it('keeps the unresolved row with its DID and links it by DID', async () => {
    const rows = await loadCommunityModerators(api, community)

    expect(rows).toEqual([
      {
        did: 'did:plc:alice',
        role: 'owner',
        handle: 'alice.local.coves.dev',
      },
      { did: 'did:plc:bob', role: 'moderator', handle: 'bob.local.coves.dev' },
      { did: 'did:plc:charlie', role: 'moderator' },
    ])

    const html = render(CommunityModerators, {
      props: { community, moderators: rows },
    }).body
    const links = Array.from(
      new JSDOM(html).window.document.querySelectorAll(
        '[data-testid="community-moderators"] li a',
      ),
      (anchor) => ({
        text: visibleText(anchor),
        href: anchor.getAttribute('href'),
      }),
    )
    expect(links).toEqual([
      {
        text: '@alice.local.coves.dev',
        href: '/profile/alice.local.coves.dev',
      },
      { text: '@bob.local.coves.dev', href: '/profile/bob.local.coves.dev' },
      { text: 'did:plc:charlie', href: '/profile/did:plc:charlie' },
    ])
  })
})

describe('loadCommunityModerators with no owner', () => {
  // The AppView serves an empty roster for an ownerless or non-hosted
  // community: no `owner` key at all.
  it.each([
    { name: 'no moderators', moderators: [], expected: [] },
    {
      name: 'one moderator',
      moderators: [roster.moderators[0]],
      expected: [
        {
          did: 'did:plc:bob',
          role: 'moderator',
          handle: 'bob.local.coves.dev',
        },
      ],
    },
  ])(
    'with $name, returns only the served rows',
    async ({ moderators, expected }) => {
      const ownerless: CommunityModeratorsOutput = {
        community: 'did:plc:roster' as DID,
        moderators,
      }

      const rows = await loadCommunityModerators(
        { ...api, getModerators: () => Promise.resolve(ownerless) },
        community,
      )

      expect(rows).toEqual(expected)
    },
  )
})
