/**
 * `<head>` metadata both permalink pages derive from a post whose body is
 * over the Markdown size limit, may hold a spoiler, or is labeled NSFW.
 */
import { JSDOM } from 'jsdom'
import type { Component } from 'svelte'
import { render } from 'svelte/server'
import { describe, expect, it, vi } from 'vitest'
import { ReactiveState } from '$lib/app/util/reactive.svelte'
import PostPage from './+page.svelte'
import CommentPage from './comment/[commenter=actor]/[crkey]/+page.svelte'

vi.mock('$env/dynamic/public', () => ({
  env: { PUBLIC_INSTANCE_URL: 'https://coves.test' },
}))

const postUri = 'at://did:plc:author/social.coves.community.postv2/one'

/** Every value a page puts in `<head>` that comes from the post. */
function headValues(
  page: typeof PostPage | typeof CommentPage,
  content: string,
  { title, nsfw }: { title?: string; nsfw?: 'author' | 'moderator' } = {},
): string[] {
  const value = {
    post: {
      uri: postUri,
      cid: 'bafytest',
      rkey: 'one',
      createdAt: '2026-10-01T00:00:00Z',
      author: { did: 'did:plc:author', handle: 'author.test' },
      community: { did: 'did:plc:community', name: 'community' },
      record: {
        content,
        title,
        labels: nsfw === 'author' ? { values: [{ val: 'nsfw' }] } : undefined,
      },
      moderation:
        nsfw === 'moderator'
          ? { state: 'clear', contentLabels: [{ value: 'nsfw' }] }
          : undefined,
      stats: { upvotes: 0, downvotes: 0, score: 0, commentCount: 0 },
    },
    comments: Promise.resolve([]),
    params: { postUri, comments: { post: postUri }, thread: {} },
  }
  const { head } = render(page as Component<{ data: unknown }>, {
    props: { data: { data: new ReactiveState(value) } },
    context: new Map([
      [
        '__request__',
        { page: { url: new URL('https://coves.test/c/community'), state: {} } },
      ],
    ]),
  })
  const { document } = new JSDOM(`<head>${head}</head>`).window
  return [
    document.title,
    ...Array.from(
      document.querySelectorAll(
        'meta[name="description"], meta[property="og:title"], meta[property="og:description"]',
      ),
      (meta) => meta.getAttribute('content') ?? '',
    ),
  ]
}

it('keeps an author-labeled NSFW body out of post titles and descriptions', () => {
  const values = headValues(PostPage, 'Private body', { nsfw: 'author' })
  expect(values.join('\n')).not.toContain('Private body')
})

it('keeps the explicit title but not the moderator-labeled NSFW body on a comment permalink', () => {
  const values = headValues(CommentPage, 'Private body', {
    nsfw: 'moderator',
    title: 'Public title',
  })
  expect(values.filter((value) => value.includes('Public title'))).toHaveLength(
    2,
  )
  expect(values.join('\n')).not.toContain('Private body')
})

describe.each([
  { name: 'post page', page: PostPage, excerpts: 4 },
  // The comment page titles an untitled post with a fixed label.
  { name: 'comment page', page: CommentPage, excerpts: 2 },
])('$name metadata for an untitled post', ({ page, excerpts }) => {
  it('quotes an oversize body as written, cut between characters', () => {
    // Emoji sit where the 80-unit title and the 200-unit description cut.
    const content = `${`${'**loud** '.padEnd(78, 'a')}😀`.padEnd(199, 'b')}😀${'c'.repeat(2100)}`
    const values = headValues(page, content)

    expect(values).toHaveLength(4)
    expect(
      values.filter((value) => value.startsWith('**loud** aaa')),
    ).toHaveLength(excerpts)
    expect(values.join('\n')).not.toMatch(/\p{Surrogate}/u)
  })

  it.each([
    { size: 'oversize', filler: 2100 },
    { size: 'short', filler: 10 },
  ])('does not show a possible spoiler from the $size body', ({ filler }) => {
    const values = headValues(
      page,
      `::: spoiler Snape kills Dumbledore\nHarry survives\n${'x'.repeat(filler)}\n:::`,
    )

    expect(values).toHaveLength(4)
    expect(values.join('\n')).not.toMatch(
      /Snape kills Dumbledore|Harry survives/,
    )
  })
})
