import { describe, expect, it, vi } from 'vitest'
import { render } from 'svelte/server'
import { JSDOM } from 'jsdom'
import type { CommunityViewDetailed } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import CommunityCard from './CommunityCard.svelte'
import CommunityHeader from './CommunityHeader.svelte'

vi.mock('$env/dynamic/public', () => ({ env: {} }))
// CommunityCard's guest "…" SidebarButton reads page.url.pathname for its selected state.
vi.mock('$app/state', () => ({
  page: {
    state: {},
    url: new URL('http://localhost/c/gardening.local.coves.dev'),
  },
}))

const community: CommunityViewDetailed = {
  did: 'did:plc:gaming' as DID,
  handle: 'gaming.lemmy-world.tdpl.io' as Handle,
  name: 'gaming',
  originSoftware: 'lemmy',
  subscriberCount: 12,
  memberCount: 3,
  postCount: 40,
  createdAt: '2026-10-01T00:00:00Z',
  allowExternalDiscovery: true,
}

const placements = {
  'sidebar card': (bridged: CommunityViewDetailed) =>
    render(CommunityCard, {
      props: { community: bridged, moderators: undefined },
    }).body,
  'page header': (bridged: CommunityViewDetailed) =>
    render(CommunityHeader, {
      props: { community: bridged, moderators: undefined },
    }).body,
}

function visibleText(element: Element): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

describe('bridged community moderation notice', () => {
  it.each([
    {
      placement: 'sidebar card' as const,
      origin: 'lemmy.world',
      originUrl: 'https://lemmy.world/c/gaming',
      text: 'Moderated on lemmy.world',
    },
    {
      placement: 'sidebar card' as const,
      origin: undefined,
      originUrl: 'https://kbin.social/m/tech',
      text: 'Moderated on kbin.social',
    },
    {
      placement: 'page header' as const,
      origin: 'lemmy.world',
      originUrl: 'https://lemmy.world/c/gaming',
      text: 'Moderated on lemmy.world',
    },
    {
      placement: 'page header' as const,
      origin: undefined,
      originUrl: 'https://kbin.social/m/tech',
      text: 'Moderated on kbin.social',
    },
  ])(
    'the $placement shows $text and no roster for $originUrl',
    ({ placement, origin, originUrl, text }) => {
      const html = placements[placement]({ ...community, origin, originUrl })
      const document = new JSDOM(html).window.document

      const notices = Array.from(
        document.querySelectorAll('[data-testid="community-moderated-on"]'),
        visibleText,
      )
      expect(notices).toEqual([text])
      expect(
        document.querySelectorAll('[data-testid="community-moderators"] li'),
      ).toHaveLength(0)
      expect(
        Array.from(document.body.querySelectorAll('*')).some(
          (element) =>
            element.children.length === 0 &&
            visibleText(element) === 'Moderators',
        ),
      ).toBe(false)
    },
  )
})
