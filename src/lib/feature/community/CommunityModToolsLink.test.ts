import { describe, expect, it, vi } from 'vitest'
import { render } from 'svelte/server'
import { JSDOM } from 'jsdom'
import type {
  CommunityViewDetailed,
  CommunityViewerState,
} from '$lib/api/coves/types'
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
  did: 'did:plc:comm' as DID,
  handle: 'gardening.local.coves.dev' as Handle,
  name: 'gardening',
  subscriberCount: 12,
  memberCount: 3,
  postCount: 40,
  createdAt: '2026-10-01T00:00:00Z',
  allowExternalDiscovery: true,
}

function renderDocument(
  component: typeof CommunityHeader | typeof CommunityCard,
  viewer: CommunityViewerState,
): Document {
  const html = render(component, {
    props: { community: { ...community, viewer } },
  }).body
  return new JSDOM(html).window.document
}

function accessibleName(anchor: HTMLAnchorElement): string {
  const label = anchor.getAttribute('aria-label')
  if (label) return label.trim()
  return (anchor.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function modToolsHrefs(document: Document): (string | null)[] {
  return Array.from(document.querySelectorAll('a'))
    .filter((anchor) => accessibleName(anchor) === 'Mod tools')
    .map((anchor) => anchor.getAttribute('href'))
}

describe.each([
  { label: 'CommunityHeader (page banner)', component: CommunityHeader },
  { label: 'CommunityCard (sidebar card)', component: CommunityCard },
])('$label Mod tools link', ({ component }) => {
  it.each<{ label: string; viewer: CommunityViewerState }>([
    { label: 'a moderator', viewer: { role: 'moderator' } },
    {
      label: 'a viewer allowed to ban',
      viewer: { communityModeration: ['ban-account'] },
    },
    {
      label: 'a viewer allowed only to grant roles',
      viewer: { communityModeration: ['grant-role'] },
    },
  ])('U11: shows "Mod tools" to $label', ({ viewer }) => {
    const document = renderDocument(component, viewer)

    expect(modToolsHrefs(document)).toEqual([
      '/c/gardening.local.coves.dev/settings',
    ])
  })

  it.each<{ label: string; viewer: CommunityViewerState }>([
    {
      label: 'an empty communityModeration list',
      viewer: { communityModeration: [] },
    },
    { label: 'no role and no communityModeration', viewer: {} },
  ])('U11: hides "Mod tools" for $label', ({ viewer }) => {
    const document = renderDocument(component, viewer)

    expect(modToolsHrefs(document)).toEqual([])
  })
})
