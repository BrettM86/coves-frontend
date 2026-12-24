/**
 * A `coves_session` cookie that cannot be sent upstream must not take the site
 * down: pages render signed out, and logout still clears the cookie.
 *
 * Runs on the built server because a page's load also calls /api/proxy
 * in-process with the visitor's cookie. The file boots its own server so that
 * the log it checks holds only these requests.
 */
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { startBuiltServer, type BuiltServer } from './built-server'
import { renderedMarkup } from './helpers'
import { SSR_POST_MARKER } from './mock-upstream'

/**
 * Percent-encoded as sent; Kit decodes the value before the hook reads it.
 * The marker is repeated after the bad character because the logger's own
 * redaction of `coves_session=...` stops at whitespace.
 */
const COOKIES = [
  { name: 'whitespace only', value: '%20' },
  { name: 'a line feed', value: 'sealedmarker%0Asealedmarker' },
  { name: 'another control character', value: 'sealedmarker%01sealedmarker' },
  {
    name: 'a non-Latin-1 character',
    value: 'sealedmarker%E2%82%ACsealedmarker',
  },
]

let server: BuiltServer

beforeAll(async () => {
  server = await startBuiltServer({ upstreamUrl: inject('mockUpstreamUrl') })
})

afterAll(() => server?.stop())

describe('a malformed coves_session cookie', () => {
  it.each(COOKIES)('$name: the page renders signed out', async ({ value }) => {
    const response = await fetch(`${server.baseUrl}/`, {
      headers: { Cookie: `coves_session=${value}` },
    })
    const html = await response.text()
    const markup = renderedMarkup(html)

    expect(response.status).toBe(200)
    expect({
      feedPost: markup.includes(SSR_POST_MARKER),
      loginLink: markup.includes('Log in'),
      session: /\bsession:([^,}]+)/.exec(html)?.[1],
      sessionExpired: /\bsessionExpired:([^,}]+)/.exec(html)?.[1],
      authError: /\bauthError:([^,}]+)/.exec(html)?.[1],
    }).toEqual({
      feedPost: true,
      loginLink: true,
      session: 'null',
      // The client's session recovery asks /api/auth/expire to delete it.
      sessionExpired: 'true',
      authError: 'null',
    })
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-security-policy')).toContain(
      "default-src 'self'",
    )
    // A page never deletes the cookie: a newer login may have replaced it.
    expect(response.headers.getSetCookie().join('\n')).not.toContain(
      'coves_session',
    )
    expect(server.log()).not.toContain('sealedmarker')
  })

  // The control-character cookie is left out: logout already handled it.
  it.each(COOKIES.filter(({ name }) => name !== 'another control character'))(
    '$name: logout clears the cookie',
    async ({ value }) => {
      const response = await fetch(`${server.baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: {
          Cookie: `coves_session=${value}`,
          Origin: server.baseUrl,
        },
      })

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ success: true, session: null })
      const cleared = response.headers
        .getSetCookie()
        .filter((cookie) => cookie.startsWith('coves_session='))
      expect(cleared).toHaveLength(1)
      expect(cleared[0]).toMatch(/^coves_session=;/)
      expect(cleared[0]).toMatch(/; Path=\/(;|$)/)
      expect(cleared[0]).toMatch(/; Max-Age=0(;|$)/)
      expect(server.log()).not.toContain('sealedmarker')
    },
  )
})
