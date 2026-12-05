import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'svelte/server'
import { JSDOM } from 'jsdom'
import type { CommunityViewerState } from '$lib/api/coves/types'
import { mockDefaultTimezone } from '$lib/feature/post/media/bluesky-time.fixture'
import CommunityBanNotice from './CommunityBanNotice.svelte'

vi.mock('$env/dynamic/public', () => ({ env: {} }))

function renderNotice(viewer?: CommunityViewerState): Document {
  const html = render(CommunityBanNotice, { props: { viewer } }).body
  return new JSDOM(html).window.document
}

function visibleText(document: Document): string {
  return (document.body.textContent ?? '').replace(/\s+/g, ' ').trim()
}

beforeEach(() => {
  mockDefaultTimezone('UTC')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('CommunityBanNotice', () => {
  it('B12: a timed ban shows the notice, the reason and the end date', () => {
    const document = renderNotice({
      banned: true,
      banReason: 'Repeated spam',
      banExpiresAt: '2026-12-05T12:00:00.000Z',
    })

    const notice = document.querySelector(
      '[data-testid="community-ban-notice"]',
    )
    expect(notice).not.toBeNull()
    const text = visibleText(document)
    expect(text).toContain('You are banned from this community.')
    expect(text).toContain('Reason: Repeated spam')
    expect(text).toContain('Your ban ends on December 5, 2026.')
    expect(text).not.toContain('This ban is permanent.')
  })

  it('B12: the server render formats the end date in UTC, not the host timezone', () => {
    mockDefaultTimezone('America/Los_Angeles')

    const document = renderNotice({
      banned: true,
      banExpiresAt: '2026-12-05T02:00:00.000Z',
    })

    expect(visibleText(document)).toContain(
      'Your ban ends on December 5, 2026.',
    )
  })

  it('B12: a ban with no expiry or reason says it is permanent and shows no reason line', () => {
    const document = renderNotice({ banned: true })

    const text = visibleText(document)
    expect(text).toContain('You are banned from this community.')
    expect(text).toContain('This ban is permanent.')
    expect(text).not.toContain('Reason:')
    expect(text).not.toContain('Your ban ends on')
  })

  it.each<{ label: string; viewer?: CommunityViewerState }>([
    { label: 'not banned', viewer: { banned: false } },
    { label: 'no viewer', viewer: undefined },
  ])('B12 guard: $label renders nothing', ({ viewer }) => {
    const document = renderNotice(viewer)

    expect(
      document.querySelector('[data-testid="community-ban-notice"]'),
    ).toBeNull()
    expect(visibleText(document)).toBe('')
  })
})
