/**
 * The community moderator area (`/c/<handle>/settings`), server-rendered:
 * who may reach it and which tabs it shows. The community and its ban list
 * are the `modarea@coves.social` fixtures in `mock-upstream.ts`, whose
 * `community.get` answers by `Authorization`: identity `a` is a moderator
 * with `ban-account` and `unban-account`, identity `b` a member with no
 * community actions.
 */
import { JSDOM } from 'jsdom'
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest'
import {
  MODAREA_BAN_REASON,
  MODAREA_BANNED_HANDLE,
  UNKNOWN_PATHS_PATH,
} from './mock-upstream'
import {
  headersFor,
  readXrpcLog,
  renderedMarkup,
  resetUpstreamLogs,
} from './helpers'

const baseUrl = inject('ssrBaseUrl')
const mockUpstreamUrl = inject('mockUpstreamUrl')

const AREA = '/c/modarea@coves.social/settings'
const BANS = `${AREA}/bans`
const TEAM = `${AREA}/team`
const REPORTS = `${AREA}/reports`
const TABS = [
  { name: 'Banned accounts', href: BANS },
  { name: 'Team', href: TEAM },
  { name: 'Reports', href: REPORTS },
]

function visibleText(element: Element): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

// The settings tabs are the area's links into its own pages.
function areaTabs(document: Document): { name: string; href: string }[] {
  return Array.from(
    document.querySelectorAll('nav.tab-bar a[href]'),
    (link) => ({
      name: visibleText(link),
      href: decodeURIComponent(
        new URL(link.getAttribute('href') ?? '', baseUrl).pathname,
      ),
    }),
  ).filter((tab) => tab.href.startsWith(AREA))
}

beforeEach(async () => {
  await resetUpstreamLogs(mockUpstreamUrl)
})

afterEach(async () => {
  const res = await fetch(`${mockUpstreamUrl}${UNKNOWN_PATHS_PATH}`)
  expect(((await res.json()) as { paths: string[] }).paths).toEqual([])
})

describe('community moderator area', () => {
  it('redirects a signed-out request for the banned accounts tab to login with its path', async () => {
    const response = await fetch(`${baseUrl}${BANS}`, { redirect: 'manual' })
    expect(response.status).toBe(302)
    const location = response.headers.get('location')
    expect(location).not.toBeNull()
    const target = new URL(location ?? '', baseUrl)
    expect(target.origin).toBe(baseUrl)
    expect(target.pathname).toBe('/login')
    expect(target.searchParams.get('redirect')).toBe(BANS)
  })

  it.each([AREA, BANS])(
    'serves a member with no community actions the standard not-found page for %s, with no ban data',
    async (path) => {
      const response = await fetch(`${baseUrl}${path}`, {
        headers: headersFor('b'),
        redirect: 'manual',
      })
      const html = await response.text()
      expect(response.status).toBe(404)

      // `src/routes/+error.svelte` renders the status as its heading.
      const document = new JSDOM(renderedMarkup(html)).window.document
      expect(
        Array.from(document.querySelectorAll('h1'), visibleText),
      ).toContain('404')

      expect({
        reason: html.includes(MODAREA_BAN_REASON),
        handle: html.includes(MODAREA_BANNED_HANDLE),
      }).toEqual({ reason: false, handle: false })

      const listBans = (await readXrpcLog(mockUpstreamUrl)).filter(
        (request) => request.path === '/xrpc/social.coves.community.listBans',
      )
      expect(listBans).toEqual([])
    },
  )

  it('shows a moderator the Banned accounts, Team and Reports tabs and a Modlog link for the community', async () => {
    const response = await fetch(`${baseUrl}${BANS}`, {
      headers: headersFor('a'),
      redirect: 'manual',
    })
    expect(response.status).toBe(200)
    const document = new JSDOM(renderedMarkup(await response.text())).window
      .document

    const links = Array.from(document.querySelectorAll('a[href]'), (link) => ({
      name: visibleText(link),
      url: new URL(link.getAttribute('href') ?? '', baseUrl),
    }))

    const modlog = links.filter((link) => link.name === 'Modlog')
    expect(
      modlog.map(({ url }) => ({
        pathname: url.pathname,
        community: url.searchParams.get('community'),
      })),
    ).toEqual([{ pathname: '/modlog', community: 'modarea@coves.social' }])

    expect(areaTabs(document)).toEqual(TABS)

    expect(
      links
        .filter((link) =>
          decodeURIComponent(link.url.pathname).startsWith(AREA),
        )
        .filter((link) => link.name === 'Settings'),
    ).toEqual([])
  })

  it('serves a moderator the Team tab with the Banned accounts, Team and Reports tabs', async () => {
    const response = await fetch(`${baseUrl}${TEAM}`, {
      headers: headersFor('a'),
      redirect: 'manual',
    })
    expect(response.status).toBe(200)
    const document = new JSDOM(renderedMarkup(await response.text())).window
      .document

    expect(areaTabs(document)).toEqual(TABS)
  })
})
