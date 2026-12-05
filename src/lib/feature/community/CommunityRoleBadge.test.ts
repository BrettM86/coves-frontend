import { describe, expect, it, vi } from 'vitest'
import { render } from 'svelte/server'
import { JSDOM } from 'jsdom'
import type {
  CommunityViewDetailed,
  CommunityViewerState,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import CommunityHeader from './CommunityHeader.svelte'

vi.mock('$env/dynamic/public', () => ({ env: {} }))

const community: CommunityViewDetailed = {
  did: 'did:plc:comm' as DID,
  handle: 'gardening.local.coves.dev' as Handle,
  name: 'gardening',
  subscriberCount: 12,
  memberCount: 3,
  postCount: 40,
  createdAt: '2026-10-01T00:00:00Z',
  allowExternalDiscovery: true,
}

function badgeTexts(viewer: CommunityViewerState): string[] {
  const html = render(CommunityHeader, {
    props: { community: { ...community, viewer } },
  }).body
  const document = new JSDOM(html).window.document
  return Array.from(
    document.querySelectorAll('[data-testid="community-role-badge"]'),
    (badge) => (badge.textContent ?? '').replace(/\s+/g, ' ').trim(),
  )
}

describe('CommunityHeader role badge', () => {
  it.each([
    { role: 'owner', viewer: { role: 'owner' }, badges: ['Owner'] },
    { role: 'moderator', viewer: { role: 'moderator' }, badges: ['Moderator'] },
    { role: 'no', viewer: { subscribed: true }, badges: [] },
  ])('shows $badges for a viewer with $role role', ({ viewer, badges }) => {
    expect(badgeTexts(viewer)).toEqual(badges)
  })
})
