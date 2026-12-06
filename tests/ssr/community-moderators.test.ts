/**
 * The community page's moderator roster, server-rendered: a hosted
 * community's owner and moderators, by profile link and role, in both the
 * sidebar card and the page header (the sidebar is hidden on phones). The
 * roster and profiles are the `roster@coves.social` fixtures in
 * `mock-upstream.ts`.
 */
import { JSDOM } from 'jsdom'
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest'
import { renderedMarkup } from './helpers'
import { UNKNOWN_PATHS_PATH } from './mock-upstream'

const baseUrl = inject('ssrBaseUrl')
const unknownPathsUrl = `${inject('mockUpstreamUrl')}${UNKNOWN_PATHS_PATH}`

function visibleText(element: Element): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

beforeEach(async () => {
  const res = await fetch(unknownPathsUrl, { method: 'DELETE' })
  expect(res.status).toBe(200)
})

afterEach(async () => {
  const res = await fetch(unknownPathsUrl)
  expect(((await res.json()) as { paths: string[] }).paths).toEqual([])
})

describe('community page moderator roster', () => {
  it('lists the owner then the moderators, linked to their profiles, in the sidebar card and the header', async () => {
    const response = await fetch(`${baseUrl}/c/roster@coves.social`, {
      redirect: 'manual',
    })
    expect(response.status).toBe(200)
    const document = new JSDOM(renderedMarkup(await response.text())).window
      .document

    const rosters = Array.from(
      document.querySelectorAll('[data-testid="community-moderators"]'),
      (roster) =>
        Array.from(roster.querySelectorAll('li'), (item) => {
          const link = item.querySelector('a')
          const text = visibleText(item)
          return {
            href: link?.getAttribute('href'),
            name: link ? visibleText(link) : undefined,
            role: ['Owner', 'Moderator'].filter((label) =>
              new RegExp(`\\b${label}\\b`).test(text),
            ),
          }
        }),
    )

    const expected = [
      {
        href: '/profile/alice.local.coves.dev',
        name: '@alice.local.coves.dev',
        role: ['Owner'],
      },
      {
        href: '/profile/bob.local.coves.dev',
        name: '@bob.local.coves.dev',
        role: ['Moderator'],
      },
      {
        href: '/profile/charlie.local.coves.dev',
        name: '@charlie.local.coves.dev',
        role: ['Moderator'],
      },
    ]
    expect(rosters).toEqual([expected, expected])
  })
})
