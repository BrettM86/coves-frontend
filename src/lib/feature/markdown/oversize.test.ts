/**
 * Server render of text over the Markdown size limit: comments show it as
 * written, and a possible ::: spoiler in it stays closed.
 */
import { JSDOM } from 'jsdom'
import { Lexer } from 'marked'
import { render } from 'svelte/server'
import { describe, expect, it, vi } from 'vitest'
import type { AtUri, CID, CommentView } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import Comment from '$lib/feature/comment/Comment.test-harness.svelte'
import { facetOver } from '$lib/feature/richtext/test-helpers'
import Markdown from './Markdown.svelte'

vi.mock('$env/dynamic/public', () => ({ env: {} }))

const postRef = {
  uri: 'at://did:plc:author/social.coves.community.postv2/one' as AtUri,
  cid: 'bafypost' as CID,
}
const FILLER = 'word '.repeat(500)

function commentBody(content: string, facets?: unknown[]): Element {
  const initialComment: CommentView = {
    uri: 'at://did:plc:bob/social.coves.community.comment/c1' as AtUri,
    cid: 'bafycomment' as CID,
    createdAt: '2026-10-01T00:00:00Z',
    indexedAt: '2026-10-01T00:00:00Z',
    author: { did: 'did:plc:bob' as DID, handle: 'bob.test' as Handle },
    post: postRef,
    record: {
      $type: 'social.coves.community.comment',
      content,
      facets,
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-10-01T00:00:00Z',
    },
    stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
  }
  const { body } = render(Comment, {
    props: { initialComment, postRef },
    context: new Map([
      [
        '__request__',
        { page: { url: new URL('https://coves.test/'), state: {} } },
      ],
    ]),
  })
  const element = JSDOM.fragment(body).querySelector('.comment-body')
  if (!element) throw new Error('Comment rendered no body')
  return element
}

/** Text outside every closed disclosure. */
function visibleText(root: Element): string {
  const copy = root.cloneNode(true) as Element
  copy
    .querySelectorAll('[inert], details:not([open]) > :not(summary)')
    .forEach((hidden) => hidden.remove())
  return copy.textContent ?? ''
}

describe('oversize comment', () => {
  it('shows an unfaceted body as written, without links, keeping breaks and wrapping', () => {
    const content = `first **line**\n\n[third](https://example.com) <b>line</b> https://example.org ${FILLER}end`
    const body = commentBody(content)

    expect(body.querySelectorAll('a, strong, b').length).toBe(0)
    const breaks = body.querySelectorAll('br')
    // Newlines show either as <br> or through a pre-wrap/pre-line class.
    expect(
      breaks.length === 2 ||
        [body, ...body.querySelectorAll('*')].some((element) =>
          /whitespace-pre-(wrap|line)/.test(
            element.getAttribute('class') ?? '',
          ),
        ),
    ).toBe(true)
    breaks.forEach((element) => element.replaceWith('\n'))
    expect(body.textContent?.trim()).toBe(content)
    expect(body.classList.contains('content-prose')).toBe(true)
  })

  it('still renders a faceted body from its facets', () => {
    const content = `read the docs ${FILLER}`
    const body = commentBody(content, [
      facetOver(content, 'docs', {
        $type: 'social.coves.richtext.facet#link',
        uri: 'https://example.com/docs',
      }),
    ])

    expect(body.querySelector('a')?.getAttribute('href')).toBe(
      'https://example.com/docs',
    )
  })
})

describe('possible spoiler in unparsed text', () => {
  const SPOILER = '::: spoiler Ending\nSnape kills Dumbledore\n:::'

  function expectClosed(root: Element): void {
    expect(visibleText(root)).toContain('Show spoiler')
    expect(visibleText(root)).not.toContain('Snape kills Dumbledore')
    // Hidden, not dropped.
    expect(root.textContent).toContain('Snape kills Dumbledore')
  }

  it.each([
    { name: 'a whole container', content: `${SPOILER}\n${FILLER}` },
    {
      name: 'an unterminated container after other text',
      content: `intro\n:::spoiler Ending\nSnape kills Dumbledore ${FILLER}`,
    },
  ])('keeps $name in an oversize comment closed', ({ content }) => {
    expectClosed(commentBody(content))
  })

  it('stays closed when the parser fails', () => {
    vi.spyOn(Lexer.prototype, 'lex').mockImplementationOnce(() => {
      throw new Error('parser failure')
    })

    expectClosed(commentBody(SPOILER))
  })
})

it('keeps oversize inline text valid inside a link', () => {
  const source = `**bold** [x](https://example.com) ${FILLER}end`
  const { body } = render(Markdown, {
    props: { source, inline: true, noLinks: true },
  })
  const root = JSDOM.fragment(body).firstElementChild

  expect(root?.tagName).toBe('SPAN')
  expect(
    root?.querySelectorAll('a, article, button, details, div, input, p, strong')
      .length,
  ).toBe(0)
  expect(root?.textContent?.trim()).toBe(source)
})
