import { describe, expect, it, vi } from 'vitest'
import { render } from 'svelte/server'
import { JSDOM } from 'jsdom'
import type { CommunityView } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import CommunityModerators from './CommunityModerators.svelte'
import type { CommunityModeratorRow } from './moderators'

vi.mock('$env/dynamic/public', () => ({ env: {} }))

const community: CommunityView = {
  did: 'did:plc:comm' as DID,
  handle: 'gardening.local.coves.dev' as Handle,
  name: 'gardening',
  subscriberCount: 12,
  memberCount: 3,
  postCount: 40,
}

function renderRoster(moderators: CommunityModeratorRow[] | undefined) {
  const html = render(CommunityModerators, {
    props: { community, moderators },
  }).body
  return new JSDOM(html).window.document
}

function visibleText(element: Element): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function hasModeratorsHeading(document: Document): boolean {
  return Array.from(document.body.querySelectorAll('*')).some(
    (element) =>
      element.children.length === 0 && visibleText(element) === 'Moderators',
  )
}

describe('CommunityModerators roster for a hosted community', () => {
  it.each([
    { rows: 'undefined', moderators: undefined, heading: false, items: 0 },
    { rows: 'empty', moderators: [], heading: false, items: 0 },
    {
      rows: 'one',
      moderators: [
        {
          did: 'did:plc:alice' as DID,
          role: 'owner',
          handle: 'alice.local.coves.dev',
        },
      ],
      heading: true,
      items: 1,
    },
  ])(
    'with $rows rows: Moderators heading shown is $heading, $items list items',
    ({ moderators, heading, items }) => {
      const document = renderRoster(moderators)

      expect(hasModeratorsHeading(document)).toBe(heading)
      expect(document.querySelectorAll('li')).toHaveLength(items)
    },
  )

  it('renders each account as @handle even when displayName is set, falling back to DID', () => {
    const document = renderRoster([
      {
        did: 'did:plc:alice' as DID,
        role: 'owner',
        handle: 'alice.local.coves.dev',
        displayName: 'Alice Example',
      },
      {
        did: 'did:plc:bob' as DID,
        role: 'moderator',
        handle: 'handle.invalid',
        displayName: 'Bob Example',
      },
      {
        did: 'did:plc:charlie' as DID,
        role: 'moderator',
      },
    ])

    const labels = Array.from(document.querySelectorAll('li a'), visibleText)
    expect(labels).toEqual([
      '@alice.local.coves.dev',
      'did:plc:bob',
      'did:plc:charlie',
    ])
  })
})
