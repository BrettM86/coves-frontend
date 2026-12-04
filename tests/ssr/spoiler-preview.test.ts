/**
 * Plaintext previews of a post (page `<head>` tags, the RSS item title) on the
 * built server: text under a `#spoiler` facet stays hidden in every one of
 * them. The fixture is an untitled post whose first line is a spoiler over
 * `SPOILER_PHRASE`, with a comment under it and a place in the `gaming` feed.
 */
import { JSDOM } from 'jsdom'
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest'
import {
  RSS_COMMUNITY,
  SPOILER_PHRASE,
  SPOILER_POST_URI,
  SPOILER_POST_VISIBLE_LINE,
  UNKNOWN_PATHS_PATH,
} from './mock-upstream'
import { renderedMarkup } from './helpers'

const baseUrl = inject('ssrBaseUrl')
const unknownPathsUrl = `${inject('mockUpstreamUrl')}${UNKNOWN_PATHS_PATH}`

const POST_PATH = '/c/attags@coves.social/post/attags-author.test/spoilerpost'
const { DOMParser } = new JSDOM('').window

const COMMENT_PATH = `${POST_PATH}/comment/attags-commenter.test/spoilercomment`

async function head(path: string): Promise<{ status: number; head: Document }> {
  const response = await fetch(`${baseUrl}${path}`, { redirect: 'manual' })
  const html = renderedMarkup(await response.text())
  return { status: response.status, head: new JSDOM(html).window.document }
}

/** Every value `selector` matches in `<head>`: the root layout adds a site-wide
 * description ahead of the page's own. */
function headValues(document: Document, selector: string): string[] {
  return Array.from(document.head.querySelectorAll(selector), (element) =>
    element.tagName === 'TITLE'
      ? (element.textContent ?? '')
      : (element.getAttribute('content') ?? ''),
  )
}

beforeEach(async () => {
  const res = await fetch(unknownPathsUrl, { method: 'DELETE' })
  expect(res.status).toBe(200)
})

afterEach(async () => {
  const res = await fetch(unknownPathsUrl)
  expect(((await res.json()) as { paths: string[] }).paths).toEqual([])
})

describe('spoiler text in plaintext previews', () => {
  it.each([
    { page: 'post page', path: POST_PATH, tag: '<title>', select: 'title' },
    {
      page: 'post page',
      path: POST_PATH,
      tag: 'og:title',
      select: 'meta[property="og:title"]',
    },
    {
      page: 'post page',
      path: POST_PATH,
      tag: 'description',
      select: 'meta[name="description"]',
    },
    {
      page: 'post page',
      path: POST_PATH,
      tag: 'og:description',
      select: 'meta[property="og:description"]',
    },
    {
      page: 'comment page',
      path: COMMENT_PATH,
      tag: 'description',
      select: 'meta[name="description"]',
    },
    {
      page: 'comment page',
      path: COMMENT_PATH,
      tag: 'og:description',
      select: 'meta[property="og:description"]',
    },
  ])('$page $tag hides the spoiler', async ({ path, select }) => {
    const page = await head(path)
    const values = headValues(page.head, select)

    // The post loaded: its visible line reached the description.
    expect(page.status).toBe(200)
    expect(
      headValues(page.head, 'meta[name="description"]').join('\n'),
    ).toContain(SPOILER_POST_VISIBLE_LINE)
    expect(values).not.toEqual([])
    expect(values.join('\n')).not.toContain(SPOILER_PHRASE)
  })

  it('RSS item title hides the spoiler', async () => {
    const response = await fetch(`${baseUrl}/c/${RSS_COMMUNITY}/rss`)
    const xml = new DOMParser().parseFromString(
      await response.text(),
      'application/xml',
    )
    const item = Array.from(xml.querySelectorAll('item')).find(
      (candidate) =>
        candidate.querySelector('guid')?.textContent === SPOILER_POST_URI,
    )
    const title = item?.querySelector('title')?.textContent ?? null

    expect(response.status).toBe(200)
    expect(title).not.toBeNull()
    expect(title).not.toContain(SPOILER_PHRASE)
  })
})
