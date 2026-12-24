import { JSDOM } from 'jsdom'
import { Lexer } from 'marked'
import { render } from 'svelte/server'
import { describe, expect, it, vi } from 'vitest'
import { facetOver } from '$lib/feature/richtext/test-helpers'
import PostBody from './PostBody.svelte'
import { LINK_URI, linkPost } from './Post.feed-card.fixture'
import { renderPost } from './Post.feed-card.render'

vi.mock('$env/dynamic/public', () => ({
  env: { PUBLIC_TITLE_OPENS_URL: 'true' },
}))

/** Matches half of a split surrogate pair, never a whole one. */
const LONE_SURROGATE = /\p{Surrogate}/u

const postBody = (
  body: string,
  collapsible: boolean,
  facets?: unknown[],
): Element => {
  const html = render(PostBody, { props: { body, collapsible, facets } }).body
  const element = JSDOM.fragment(html).firstElementChild
  if (!element) throw new Error('PostBody rendered nothing')
  return element
}

describe('long post body', () => {
  // The emoji spans units 999 and 1000, where the collapsed preview cuts.
  const lead = '**lead** [x](https://example.com) '.padEnd(999, 'a')
  const body = `${lead}😀${'b'.repeat(1200)}`

  it.each([
    { state: 'collapsed', collapsible: true, shown: lead },
    { state: 'expanded', collapsible: false, shown: body },
  ])(
    'stays plain over the Markdown limit when $state',
    ({ collapsible, shown }) => {
      const element = postBody(body, collapsible)

      expect(element.querySelectorAll('a, strong').length).toBe(0)
      expect(element.textContent?.trim()).toBe(shown)
    },
  )

  it('shows and parses only the first 1000 units of an eligible body when collapsed', () => {
    const parser = vi.spyOn(Lexer.prototype, 'lex')
    const element = postBody('a'.repeat(1000) + 'b'.repeat(500), true)

    expect(element.textContent?.trim()).toBe('a'.repeat(1000))
    expect(parser.mock.calls.map(([source]) => source)).toEqual([
      'a'.repeat(1000),
    ])
  })

  // The last closing fence lies past the preview, so the slice alone reads as
  // an ordinary paragraph.
  const spoiler = (filler: number) =>
    `**intro**\n\n::: spoiler Ending\nSnape kills Dumbledore ${'x'.repeat(filler)}\n:::`

  it.each([
    { size: 'oversize', body: spoiler(2100) },
    { size: 'Markdown-eligible', body: spoiler(1400) },
    {
      size: 'eligible two-spoiler',
      body: `::: spoiler Middle\nHarry survives\n:::\n\n${spoiler(1400)}`,
    },
  ])(
    'keeps a possible spoiler in an $size body closed in the collapsed preview',
    ({ body }) => {
      const element = postBody(body, true)
      element.querySelectorAll('[inert]').forEach((hidden) => hidden.remove())

      expect(element.textContent).toContain('Show spoiler')
      expect(element.textContent).not.toContain('Snape kills Dumbledore')
    },
  )

  describe.each(['::: spoiler', ':::spoiler'])('nested %s', (marker) => {
    const start = `${marker} Outer\nbefore\n${marker} Inner\ninner secret`
    const middle = '\n:::\nouter secret'
    const filler = 'x'.repeat(1100)

    it.each([
      ['inside Inner', `${start}${filler}${middle}\n:::`],
      ['after Inner', `${start}${middle}${filler}\n:::`],
    ])('conceals a preview cut %s', (_, body) => {
      const preview = postBody(body, true)
      expect(preview.textContent).toContain('inner secret')
      preview.querySelectorAll('[inert]').forEach((hidden) => hidden.remove())
      expect(preview.textContent).not.toMatch(
        /inner secret|outer secret|before/,
      )
    })

    it('keeps both disclosures closed in the expanded body', () => {
      const expanded = postBody(`${start}${middle}${filler}\n:::`, false)
      expect(expanded.querySelector('[inert]')?.textContent).toContain(
        'outer secret',
      )
      expect(expanded.querySelector('[inert] [inert]')?.textContent).toContain(
        'inner secret',
      )
    })
  })

  it('formats the collapsed preview of an eligible body whose spoiler ends inside it', () => {
    const element = postBody(
      `**intro**\n\n::: spoiler Ending\nSnape kills Dumbledore\n:::\n\n${'x'.repeat(1400)}`,
      true,
    )

    expect(element.querySelector('strong')?.textContent).toBe('intro')
    expect(element.querySelector('label')?.textContent?.trim()).toBe('Ending')
    expect(element.querySelector('[inert]')?.textContent?.trim()).toBe(
      'Snape kills Dumbledore',
    )
  })

  it('formats an eligible body with a spoiler as usual when expanded', () => {
    const element = postBody(spoiler(1400), false)

    expect(element.querySelector('strong')?.textContent).toBe('intro')
    expect(element.querySelector('label')?.textContent?.trim()).toBe('Ending')
    expect(element.querySelector('[inert]')?.textContent).toContain(
      'Snape kills Dumbledore',
    )
    expect(element.textContent).not.toContain(':::')
  })
})

describe('long faceted post body', () => {
  const feature = (name: string) => ({
    $type: `social.coves.richtext.facet#${name}`,
  })

  /** The body section of a cozy post, in a feed or on the post page. */
  function cozyBody(
    content: string,
    facets: unknown[],
    expandBody: boolean,
  ): Element {
    const post = linkPost({ body: content })
    if (!post.record) throw new Error('Fixture has no record')
    const element = renderPost(
      { ...post, record: { ...post.record, facets } },
      { view: 'cozy', expandBody },
    ).querySelector(expandBody ? '.post-body' : '.feed-body-preview')
    if (!element) throw new Error('Post rendered no body')
    return element
  }

  it.each([
    {
      caller: 'a collapsed PostBody',
      renderBody: (body: string, facets: unknown[]) =>
        postBody(body, true, facets),
      expandControls: 1,
    },
    {
      caller: 'a feed card',
      renderBody: (body: string, facets: unknown[]) =>
        cozyBody(body, facets, false),
      expandControls: 0,
    },
  ])(
    'cuts $caller at 1000 units and conceals a spoiler crossing the cut',
    ({ renderBody, expandControls }) => {
      const lead = 'a'.repeat(980)
      const secret = `Snape kills Dumbledore ${'x'.repeat(100)}`
      const body = `${lead}${secret}${'b'.repeat(1200)}`
      const element = renderBody(body, [
        facetOver(body, secret, feature('spoiler')),
      ])

      expect(element.textContent?.trim()).toBe(`${lead}Snape kills Dumbledo`)
      expect(element.querySelectorAll('button[title="Expand"]').length).toBe(
        expandControls,
      )
      element.querySelectorAll('[inert]').forEach((hidden) => hidden.remove())
      expect(element.textContent?.trim()).toBe(lead)
    },
  )

  // "é" is one unit and two bytes: the feed limit counts units.
  it.each([
    { place: 'the post page', expandBody: true, lead: 'é'.repeat(1400) },
    {
      place: 'a feed card of exactly 1000 units',
      expandBody: false,
      lead: 'é'.repeat(996),
    },
  ])('shows the whole body on $place', ({ expandBody, lead }) => {
    const body = `${lead}loud`
    const element = cozyBody(
      body,
      [facetOver(body, 'loud', feature('bold'))],
      expandBody,
    )

    expect(element.textContent?.trim()).toBe(body)
    expect(element.querySelector('.font-bold')?.textContent).toBe('loud')
  })
})

describe('compact title of a post with an oversize body', () => {
  /** The heading of a compact row, for an untitled post unless titled. */
  function heading(
    content: string,
    title?: string,
    facets?: unknown[],
  ): Element {
    const post = linkPost({ body: content })
    if (!post.record) throw new Error('Fixture has no record')
    const element = renderPost(
      { ...post, record: { ...post.record, title, facets } },
      { view: 'compact' },
    ).querySelector('h2')
    if (!element) throw new Error('Compact row has no title')
    return element
  }

  it('shows the excerpt as written, cut between characters', () => {
    // The emoji spans units 118 and 119, where the 120-unit excerpt cuts.
    const element = heading(
      `${'**loud** _word_ '.padEnd(118, 'a')}😀${'b'.repeat(2100)}`,
    )

    expect(element.querySelectorAll('strong, em').length).toBe(0)
    expect(element.textContent?.trim().startsWith('**loud** _word_ aaa')).toBe(
      true,
    )
    expect(element.textContent).not.toMatch(LONE_SURROGATE)
  })

  it.each([0, 2100])(
    'keeps a redacted excerpt literal with %i trailing units',
    (length) => {
      const secret = 'hidden'.repeat(350)
      const content = `**lead** ${secret} _end_${'x'.repeat(length)}`
      const element = heading(content, undefined, [
        facetOver(content, secret, {
          $type: 'social.coves.richtext.facet#spoiler',
        }),
      ])
      expect(element.textContent).toContain('**lead** [spoiler] _end_')
      expect(element.textContent).not.toContain('hidden')
    },
  )

  it('links Show spoiler to the post even when titles open attached URLs', () => {
    const body = `::: spoiler Snape kills Dumbledore\n${'x'.repeat(2100)}\n:::`
    expect(
      heading(body, 'Review').querySelector('a')?.getAttribute('href'),
    ).toBe(LINK_URI)
    const element = heading(body)
    expect(element.textContent?.trim()).toBe('Show spoiler')
    expect(element.querySelector('a')?.getAttribute('href')).toMatch(
      /^\/c\/[^/]+\/post\/mayalin\.coves\.social\/naptime$/,
    )
  })

  it('still formats a real title', () => {
    const element = heading('x'.repeat(2100), 'A **real** title')

    expect(element.querySelector('strong')?.textContent).toBe('real')
  })
})
