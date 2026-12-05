import { beforeEach, describe, expect, inject, it } from 'vitest'
import { JSDOM } from 'jsdom'
import {
  headersFor,
  readXrpcLog,
  renderedMarkup,
  resetUpstreamLogs,
} from './helpers'
import {
  MODLOG_ACCOUNT_BAN_ACCOUNT_HANDLE,
  MODLOG_ACCOUNT_BAN_ACTOR,
  MODLOG_ACCOUNT_BAN_COMMUNITY_NAME,
  MODLOG_ACCOUNT_BAN_MODERATOR_HANDLE,
  MODLOG_DAY_EDGE_ACTOR,
} from './mock-upstream'

const baseUrl = inject('ssrBaseUrl')
const mockUpstreamUrl = inject('mockUpstreamUrl')

beforeEach(async () => {
  await resetUpstreamLogs(mockUpstreamUrl)
})

/** Text content with runs of whitespace collapsed, as a reader sees it. */
function visibleText(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
}

describe('public moderation log SSR', () => {
  it('A0: renders the redesigned log: day heading, entry line, inline snapshot, toolbar and sidebar link', async () => {
    const response = await fetch(`${baseUrl}/modlog`)
    const html = await response.text()
    const markup = renderedMarkup(html)
    const { window } = new JSDOM(markup)
    const document = window.document
    const entry = document.querySelector('[data-action-id="act-2"]')
    const main = document.querySelector('main')
    const headings = [...(main?.querySelectorAll('h2, h3') ?? [])].map(
      (heading) => visibleText(heading),
    )
    const buttons = [...(main?.querySelectorAll('button') ?? [])].map(
      (button) => visibleText(button),
    )
    const snapshotHolders = [...(entry?.querySelectorAll('*') ?? [])].filter(
      (element) =>
        element.children.length === 0 &&
        element.textContent?.includes('Free Steam keys'),
    )
    const leftNav = document.querySelector('nav[aria-label="Sidebar"]')
    const rightSidebar = document
      .querySelector('a[href="/community-guidelines"]')
      ?.closest('aside')
    const guidelines = rightSidebar?.querySelector(
      'a[href="/community-guidelines"]',
    )
    const rightModlog = rightSidebar?.querySelector('a[href="/modlog"]')

    expect(response.status).toBe(200)
    expect(headings.some((heading) => heading.includes('Oct 12'))).toBe(true)
    expect(visibleText(entry)).toContain('@rss-author.test removed a post')
    expect(snapshotHolders.length).toBeGreaterThan(0)
    for (const holder of snapshotHolders) {
      expect(holder.closest('details') === null).toBe(true)
    }
    expect(visibleText(entry)).toContain('Gaming')
    expect(visibleText(entry)).toContain('Spam')
    expect(buttons).toContain('All actions')
    expect(buttons).toContain('All communities')
    expect(buttons).toContain('More filters')
    expect(markup).not.toMatch(/action id/i)
    expect(markup).not.toContain('name="actionId"')
    expect(visibleText(document.body)).not.toContain('act-2')
    expect(leftNav instanceof window.HTMLElement).toBe(true)
    expect(leftNav?.querySelectorAll('a[href="/modlog"]').length).toBe(0)
    expect(rightModlog instanceof window.HTMLAnchorElement).toBe(true)
    expect(visibleText(rightModlog)).toBe('Moderation log')
    if (!guidelines || !rightModlog) return
    expect(
      guidelines.compareDocumentPosition(rightModlog) &
        window.Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('A0: the admin view has no action-ID filter or action-ID text', async () => {
    const response = await fetch(`${baseUrl}/modlog?view=admin`, {
      headers: headersFor('a'),
    })
    const markup = renderedMarkup(await response.text())
    const document = new JSDOM(markup).window.document

    expect(response.status).toBe(200)
    expect(markup).not.toContain('name="actionId"')
    expect(markup).not.toMatch(/action id/i)
    expect(visibleText(document.body)).not.toContain('adm-ssr-2')
  })

  it('A1: concurrent admin requests isolate authority, actions, and private names across rounds', async () => {
    for (let round = 0; round < 2; round++) {
      const responses = await Promise.all(
        (['a', 'b', null] as const).map((identity) =>
          fetch(`${baseUrl}/modlog?view=admin&action=label`, {
            headers: headersFor(identity),
          }),
        ),
      )
      const markups = await Promise.all(
        responses.map(async (response) =>
          renderedMarkup(await response.text()),
        ),
      )
      expect(responses.map((response) => response.status)).toEqual([
        200, 200, 200,
      ])
      expect(markups[0]).toContain('ssr-admin-only')
      for (const markup of markups.slice(1)) {
        expect(markup).not.toContain('ssr-admin-only')
        expect(
          [...markup.matchAll(/data-action-id="([^"]*)"/g)].map(
            (match) => match[1],
          ),
        ).toEqual(['act-2', 'act-1'])
      }
    }

    const requests = await readXrpcLog(mockUpstreamUrl)
    const adminActions = requests.filter(
      (request) =>
        request.path === '/xrpc/social.coves.moderation.listAdminActions',
    )
    expect(adminActions).toHaveLength(2)
    for (const request of adminActions) {
      expect(request.authorization).toBe('Bearer a')
      expect(Object.fromEntries(new URLSearchParams(request.query))).toEqual({
        action: 'label',
        limit: '50',
      })
    }
    const authority = requests.filter(
      (request) =>
        request.path === '/xrpc/social.coves.actor.getViewerAuthority',
    )
    expect(
      authority.filter((request) => request.authorization === 'Bearer a'),
    ).toHaveLength(2)
    expect(
      authority.filter((request) => request.authorization === 'Bearer b'),
    ).toHaveLength(2)
    expect(
      authority.filter((request) => request.authorization === null),
    ).toHaveLength(0)
  })

  it('M12-B7: looks up the action actor and subject community upstream', async () => {
    const response = await fetch(`${baseUrl}/modlog`)
    await response.text()
    const upstream = await readXrpcLog(mockUpstreamUrl)

    expect(response.status).toBe(200)
    expect(
      upstream.some(
        (request) =>
          request.path === '/xrpc/social.coves.actor.getProfile' &&
          new URLSearchParams(request.query).get('actor') ===
            'did:plc:rssauthorabcdefghijklm',
      ),
    ).toBe(true)
    expect(
      upstream.some(
        (request) =>
          request.path === '/xrpc/social.coves.community.get' &&
          new URLSearchParams(request.query).get('community') ===
            'did:plc:gamingcommunityabcdefgh',
      ),
    ).toBe(true)
  })

  it.each([
    ['signed out', null],
    ['signed in as a non-admin', 'b'],
    ['signed in as an admin', 'a'],
  ] as const)(
    'C17-A: %s sees the public snapshot inline as escaped text, without admin snapshots',
    async (_viewer, identity) => {
      const response = await fetch(`${baseUrl}/modlog`, {
        headers: headersFor(identity),
      })
      const html = await response.text()
      const entry = new JSDOM(
        renderedMarkup(html),
      ).window.document.querySelector('[data-action-id="act-2"]')

      expect(response.status).toBe(200)
      expect(entry?.textContent).toContain('<b>ssr-snapshot-public</b>')
      expect(entry?.querySelectorAll('b').length).toBe(0)
      expect(entry?.querySelectorAll('details').length).toBe(0)
      expect(html).not.toContain('ssr-snapshot-admin-only')
    },
  )

  it('C17-A: the admin view shows the admin-only snapshot inline', async () => {
    const response = await fetch(`${baseUrl}/modlog?view=admin`, {
      headers: headersFor('a'),
    })
    const document = new JSDOM(renderedMarkup(await response.text())).window
      .document
    const entry = document.querySelector('[data-action-id="adm-ssr-2"]')

    expect(response.status).toBe(200)
    expect(entry?.textContent).toContain('ssr-snapshot-admin-only')
    expect(entry?.querySelectorAll('details').length).toBe(0)
  })

  it('F2: day headings group in UTC on the server, whatever its time zone', async () => {
    // The server runs in America/Los_Angeles (global-setup), where this
    // entry's 00:30 UTC falls on Oct 11.
    const response = await fetch(
      `${baseUrl}/modlog?actor=${MODLOG_DAY_EDGE_ACTOR}`,
    )
    const document = new JSDOM(renderedMarkup(await response.text())).window
      .document
    const headings = [
      ...(document.querySelector('main')?.querySelectorAll('h2, h3') ?? []),
    ].map((heading) => visibleText(heading))

    expect(response.status).toBe(200)
    expect(document.querySelector('[data-action-id="act-day-edge"]')).not.toBe(
      null,
    )
    // From 2027 the heading carries the year ("Oct 12, 2026").
    expect(headings.some((heading) => /^Oct 12\b/.test(heading))).toBe(true)
    expect(headings.some((heading) => /^Oct 11\b/.test(heading))).toBe(false)
  })

  it('B0: renders a community ban of an account with the account linked by handle', async () => {
    const response = await fetch(
      `${baseUrl}/modlog?actor=${MODLOG_ACCOUNT_BAN_ACTOR}`,
    )
    const document = new JSDOM(renderedMarkup(await response.text())).window
      .document
    const entry = document.querySelector('[data-action-id="act-account-ban"]')
    const accountLink = [...(entry?.querySelectorAll('a') ?? [])].find(
      (link) => visibleText(link) === `@${MODLOG_ACCOUNT_BAN_ACCOUNT_HANDLE}`,
    )

    expect(response.status).toBe(200)
    expect(entry).not.toBe(null)
    expect(visibleText(entry?.querySelector('p'))).toBe(
      `@${MODLOG_ACCOUNT_BAN_MODERATOR_HANDLE} banned @${MODLOG_ACCOUNT_BAN_ACCOUNT_HANDLE} from ${MODLOG_ACCOUNT_BAN_COMMUNITY_NAME}`,
    )
    expect(accountLink?.getAttribute('href')).toBe(
      `/profile/${MODLOG_ACCOUNT_BAN_ACCOUNT_HANDLE}`,
    )
  })

  it('F1: a reversed date range renders the invalid-filters page with a dates chip', async () => {
    const response = await fetch(
      `${baseUrl}/modlog?since=2026-10-10T00:00:00Z&until=2026-10-02T00:00:00Z`,
    )
    const document = new JSDOM(renderedMarkup(await response.text())).window
      .document

    expect(response.status).toBe(200)
    expect(
      document
        .querySelector('[data-modlog-clear-filters]')
        ?.getAttribute('href'),
    ).toBe('/modlog')
    expect(
      document
        .querySelector('[data-filter-chip="dates"]')
        ?.getAttribute('href'),
    ).toBe('/modlog')
  })

  it.each([
    ['signed out', null],
    ['signed in as account a', 'a'],
  ] as const)(
    'B10: %s renders the newest public actions without requesting admin actions',
    async (_viewer, identity) => {
      const response = await fetch(`${baseUrl}/modlog`, {
        headers: headersFor(identity),
      })
      const markup = renderedMarkup(await response.text())
      const actionIds = [...markup.matchAll(/data-action-id="([^"]*)"/g)].map(
        (match) => match[1],
      )
      const upstream = await readXrpcLog(mockUpstreamUrl)
      const paths = upstream.map((request) => request.path)

      expect(response.status).toBe(200)
      expect(actionIds).toEqual(['act-2', 'act-1'])
      expect(markup).toMatch(/<title[^>]*>[^<]*Moderation log[^<]*<\/title>/)
      expect(markup).not.toContain('No moderation actions yet')
      expect(paths).toContain('/xrpc/social.coves.moderation.listActions')
      expect(paths).not.toContain(
        '/xrpc/social.coves.moderation.listAdminActions',
      )
    },
  )
})
