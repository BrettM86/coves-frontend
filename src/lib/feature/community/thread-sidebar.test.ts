import { expect, it, vi } from 'vitest'
import type { DID } from '$lib/types/atproto'
import { loadThreadSidebar } from './thread-sidebar'

const ref = { did: 'did:plc:garden' as DID, name: 'garden' }
const community = {
  ...ref,
  banner: 'https://example.test/banner.jpg',
  description: 'Welcome',
  subscriberCount: 12,
  memberCount: 3,
  postCount: 40,
  allowExternalDiscovery: true,
  createdAt: '2026-01-01T00:00:00Z',
}

function client() {
  return {
    getCommunity: vi.fn().mockResolvedValue(community),
    getModerators: vi.fn().mockResolvedValue({
      community: ref.did,
      owner: { subject: 'did:plc:owner', role: 'owner' },
      moderators: [],
    }),
    getProfile: vi.fn().mockResolvedValue({ handle: 'owner.test' }),
  }
}

it('loads the thread banner, stats and local moderators by community DID', async () => {
  const api = client()
  const details = await loadThreadSidebar(api, ref)
  expect(api.getCommunity).toHaveBeenCalledWith({ community: ref.did })
  expect(details.community).toEqual(community)
  expect(details.moderators).toEqual([
    { did: 'did:plc:owner', role: 'owner', handle: 'owner.test' },
  ])
})

it.each(['failed', 'wrong DID'])(
  'retains the embedded community when the lookup is %s',
  async (reason) => {
    const api = client()
    if (reason === 'failed')
      api.getCommunity.mockRejectedValue(new Error('offline'))
    else
      api.getCommunity.mockResolvedValue({
        ...community,
        did: 'did:plc:another',
      })
    const details = await loadThreadSidebar(api, ref)
    expect(details.community).toEqual(ref)
    expect(details.moderators).toBeUndefined()
    expect(api.getModerators).not.toHaveBeenCalled()
  },
)
