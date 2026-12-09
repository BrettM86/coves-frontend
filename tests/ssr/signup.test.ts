/**
 * Signup wiring against the built node server: the Turnstile CSP allowance is
 * scoped to /signup, the page makes no handle-availability call during SSR,
 * and /login links into /signup with a full document load.
 */
import { beforeEach, describe, expect, inject, it } from 'vitest'
import { JSDOM } from 'jsdom'
import { readXrpcLog, renderedMarkup, resetUpstreamLogs } from './helpers'

const baseUrl = inject('ssrBaseUrl')
const mockUpstreamUrl = inject('mockUpstreamUrl')

beforeEach(async () => {
  await resetUpstreamLogs(mockUpstreamUrl)
})

/** The source list of one CSP directive, split into tokens. */
function directive(csp: string, name: string): string[] {
  const match = new RegExp(`(?:^|;)\\s*${name} ([^;]*)`).exec(csp)
  return (match?.[1] ?? '').trim().split(/\s+/).filter(Boolean)
}

async function loginSignupLink(path: string): Promise<Element | null> {
  const response = await fetch(`${baseUrl}${path}`)
  expect(response.status).toBe(200)
  const { window } = new JSDOM(renderedMarkup(await response.text()))
  return window.document.querySelector('main a[href^="/signup"]')
}

describe('GET /signup', () => {
  it('allows Cloudflare Turnstile in script-src and frame-src', async () => {
    const response = await fetch(`${baseUrl}/signup`)
    await response.text()

    expect(response.status).toBe(200)
    const csp = response.headers.get('content-security-policy') ?? ''
    expect(directive(csp, 'script-src')).toContain(
      'https://challenges.cloudflare.com',
    )
    expect(directive(csp, 'frame-src')).toContain(
      'https://challenges.cloudflare.com',
    )
  })

  it('does not check handle availability during SSR', async () => {
    const response = await fetch(`${baseUrl}/signup`)
    await response.text()

    expect(response.status).toBe(200)
    const paths = (await readXrpcLog(mockUpstreamUrl)).map(
      (request) => request.path,
    )
    expect(
      paths.filter((path) => path.includes('checkHandleAvailability')),
    ).toEqual([])
  })
})

describe('GET /login', () => {
  it('does not allow Cloudflare Turnstile', async () => {
    const response = await fetch(`${baseUrl}/login`)
    await response.text()

    expect(response.headers.get('content-security-policy')).not.toContain(
      'challenges.cloudflare.com',
    )
  })

  it.each([
    { path: '/login', href: '/signup' },
    {
      path: '/login?redirect=%2Fc%2Fnews%3Fsort%3Dnew',
      href: '/signup?redirect=%2Fc%2Fnews%3Fsort%3Dnew',
    },
  ])('$path links to $href with a full page load', async ({ path, href }) => {
    const link = await loginSignupLink(path)

    expect(link?.getAttribute('href')).toBe(href)
    expect(link?.hasAttribute('data-sveltekit-reload')).toBe(true)
  })
})
