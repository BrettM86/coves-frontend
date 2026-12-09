/**
 * An upstream rate limit during a server-side page load reaches the visitor
 * (and a crawler) as a 429 with a Retry-After, not as a server error. Other
 * upstream failures keep their 500.
 */
import { JSDOM } from 'jsdom'
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest'
import { renderedMarkup } from './helpers'
import {
  RATE_LIMITED_BARE_HANDLE,
  RATE_LIMITED_HANDLE,
  UNKNOWN_PATHS_PATH,
  UPSTREAM_FAILING_HANDLE,
} from './mock-upstream'

const baseUrl = inject('ssrBaseUrl')
const unknownPathsUrl = `${inject('mockUpstreamUrl')}${UNKNOWN_PATHS_PATH}`

beforeEach(async () => {
  const res = await fetch(unknownPathsUrl, { method: 'DELETE' })
  expect(res.status).toBe(200)
})

afterEach(async () => {
  const res = await fetch(unknownPathsUrl)
  expect(((await res.json()) as { paths: string[] }).paths).toEqual([])
})

describe('post page when resolving the owner handle fails upstream', () => {
  it.each([
    {
      upstream: '429 with Retry-After: 30',
      owner: RATE_LIMITED_HANDLE,
      status: 429,
      retryAfter: '30',
      heading: '429',
    },
    {
      upstream: '429 without Retry-After',
      owner: RATE_LIMITED_BARE_HANDLE,
      status: 429,
      retryAfter: '60',
      heading: '429',
    },
    {
      upstream: '500',
      owner: UPSTREAM_FAILING_HANDLE,
      status: 500,
      retryAfter: null,
      heading: '500',
    },
  ])(
    'upstream $upstream gives the page $status',
    async ({ owner, status, retryAfter, heading }) => {
      const response = await fetch(
        `${baseUrl}/c/attags@coves.social/post/${owner}/ratelimitpost`,
        { redirect: 'manual' },
      )
      const html = await response.text()
      // `src/routes/+error.svelte` renders the status as its heading.
      const document = new JSDOM(renderedMarkup(html)).window.document

      expect({
        status: response.status,
        retryAfter: response.headers.get('retry-after'),
        headings: Array.from(document.querySelectorAll('h1'), (element) =>
          (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
        ),
      }).toEqual({ status, retryAfter, headings: [heading] })
    },
  )
})
