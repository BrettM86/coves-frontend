/**
 * Server render of the profile page header: an aggregator (automated)
 * account shows the bot icon, labelled "Bot account", beside its name; any
 * other account shows none.
 */
import { JSDOM } from 'jsdom'
import { render } from 'svelte/server'
import { describe, expect, it, vi } from 'vitest'
import type { ProfileViewDetailed } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'

vi.mock('$env/dynamic/public', () => ({
  env: { PUBLIC_INSTANCE_URL: 'https://coves.test' },
}))
vi.stubGlobal('__VERSION__', 'test')

import ProfileHeader from './ProfileHeader.svelte'

const plainProfile: ProfileViewDetailed = {
  did: 'did:plc:alice' as DID,
  handle: 'alice.coves.test' as Handle,
  displayName: 'Alice',
  createdAt: '2026-01-01T00:00:00.000Z',
}

const aggregatorProfile: ProfileViewDetailed = {
  did: 'did:plc:newsbot' as DID,
  handle: 'news.coves.test' as Handle,
  displayName: 'News Bot',
  createdAt: '2026-01-01T00:00:00.000Z',
  aggregator: true,
}

function renderHeader(profile: ProfileViewDetailed): Document {
  const { body } = render(ProfileHeader, {
    props: { profile },
    context: new Map([
      [
        '__request__',
        {
          page: {
            url: new URL(`/profile/${profile.handle}`, 'https://coves.test'),
          },
        },
      ],
    ]),
  })
  return new JSDOM(body).window.document
}

/** Elements exposed to assistive tech as an image named "Bot account". */
function botIcons(doc: Document): Element[] {
  return [...doc.querySelectorAll('[role="img"][aria-label="Bot account"]')]
}

describe('profile header bot icon', () => {
  it('shows the Lucide bot icon labelled "Bot account" next to an aggregator name', () => {
    const doc = renderHeader(aggregatorProfile)

    const heading = doc.querySelector('h1')
    expect(heading?.textContent).toContain('News Bot')
    const icons = botIcons(doc)
    expect(icons).toHaveLength(1)
    const [icon] = icons
    if (!icon) throw new Error('no bot icon')
    expect(icon.getAttribute('title')).toBe('Bot account')
    expect(
      icon.matches('.lucide-bot') || icon.querySelector('.lucide-bot') !== null,
    ).toBe(true)
    // Beside the name: in the heading's identity column, after the name text.
    if (!heading?.parentElement) throw new Error('no profile heading')
    expect(heading.parentElement.contains(icon)).toBe(true)
    expect(heading.contains(icon)).toBe(false)
    expect(
      heading.compareDocumentPosition(icon) &
        4 /* DOCUMENT_POSITION_FOLLOWING */,
    ).toBe(4)
  })

  it('shows no bot icon for a plain profile', () => {
    const doc = renderHeader({ ...plainProfile, aggregator: false })

    expect(doc.querySelector('h1')?.textContent).toContain('Alice')
    expect(botIcons(doc)).toEqual([])
    expect(doc.body.innerHTML).not.toContain('Bot account')
    expect(doc.querySelector('.lucide-bot')).toBeNull()
  })
})
