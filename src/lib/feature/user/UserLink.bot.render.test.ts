/**
 * Server render of UserLink, which names post and comment authors: an
 * aggregator (automated) account shows the bot icon, labelled "Bot account",
 * after its name; any other account shows none.
 */
import { JSDOM } from 'jsdom'
import { render } from 'svelte/server'
import { describe, expect, it, vi } from 'vitest'
import type { AuthorView } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'

vi.mock('$env/dynamic/public', () => ({ env: {} }))

import UserLink from './UserLink.svelte'

const plainAuthor: AuthorView = {
  did: 'did:plc:alice4x7k' as DID,
  handle: 'alice.coves.social' as Handle,
  displayName: 'Alice',
}

const aggregatorAuthor: AuthorView = {
  did: 'did:plc:newsbot9q2' as DID,
  handle: 'news.coves.social' as Handle,
  displayName: 'News Bot',
  aggregator: true,
}

function renderUserLink(user: AuthorView): Document {
  const { body } = render(UserLink, { props: { user } })
  return new JSDOM(body).window.document
}

/** Elements exposed to assistive tech as an image named "Bot account". */
function botIcons(doc: Document): Element[] {
  return [...doc.querySelectorAll('[role="img"][aria-label="Bot account"]')]
}

describe('UserLink bot icon', () => {
  it('shows the Lucide bot icon labelled "Bot account" after an aggregator name', () => {
    const doc = renderUserLink(aggregatorAuthor)

    const link = doc.querySelector('a')
    expect(link?.getAttribute('href')).toBe('/profile/news.coves.social')
    const icons = botIcons(doc)
    expect(icons).toHaveLength(1)
    const [icon] = icons
    if (!icon) throw new Error('no bot icon')
    expect(icon.getAttribute('title')).toBe('Bot account')
    expect(
      icon.matches('.lucide-bot') || icon.querySelector('.lucide-bot') !== null,
    ).toBe(true)
    expect(link?.contains(icon)).toBe(true)
    // After the account name, not before it.
    const name = [...(link?.querySelectorAll('span') ?? [])].find(
      (span) => span.textContent?.trim() === '@news.coves.social',
    )
    if (!name) throw new Error('account name span not rendered')
    expect(name.contains(icon)).toBe(false)
    expect(
      name.compareDocumentPosition(icon) & 4 /* DOCUMENT_POSITION_FOLLOWING */,
    ).toBe(4)
  })

  it('shows no bot icon for a plain author', () => {
    const doc = renderUserLink({ ...plainAuthor, aggregator: false })

    expect(doc.querySelector('a')).not.toBeNull()
    expect(botIcons(doc)).toEqual([])
    expect(doc.body.innerHTML).not.toContain('Bot account')
    expect(doc.querySelector('.lucide-bot')).toBeNull()
  })
})
