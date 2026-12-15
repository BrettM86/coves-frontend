import { describe, it, expect } from 'vitest'
import { render } from 'svelte/server'
import { JSDOM } from 'jsdom'
import Markdown from './Markdown.svelte'

/** Visible text of an SSR render, with markup and Svelte's comment markers gone. */
const visibleText = (html: string): string =>
  html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** The exact configuration PostMeta.svelte uses for post titles. */
const renderTitle = (source: string): string =>
  visibleText(
    render(Markdown, { props: { source, inline: true, noLinks: true } }).body,
  )

/** Inline rendering without the linkless variant, e.g. inline body text. */
const renderInline = (source: string): string =>
  visibleText(render(Markdown, { props: { source, inline: true } }).body)

interface TitleCase {
  readonly label: string
  readonly source: string
  readonly expected: string
}

// Real-world shapes: a title that begins with "#" is common (issue numbers,
// rankings, tags), and a "-" or ">" opener is an easy typo away.
const TITLE_CASES: readonly TitleCase[] = [
  { label: 'atx heading', source: '# 1 pick', expected: '1 pick' },
  { label: 'level-two heading', source: '## h2 title', expected: 'h2 title' },
  { label: 'bullet list', source: '- item', expected: 'item' },
  { label: 'ordered list', source: '1. num', expected: 'num' },
  { label: 'blockquote', source: '> quoted', expected: 'quoted' },
  {
    label: 'plain text (control)',
    source: 'plain title',
    expected: 'plain title',
  },
]

describe('Markdown inline noLinks - post titles', () => {
  it.each(TITLE_CASES)(
    'renders the text of a $label title',
    ({ source, expected }) => {
      expect(renderTitle(source)).toContain(expected)
    },
  )

  it('keeps words in adjacent paragraphs separated', () => {
    expect(renderTitle('High tide\n\nLow tide')).toBe('High tide Low tide')
  })

  it('never renders a non-empty title as empty', () => {
    const blanked = TITLE_CASES.filter(
      ({ source }) => renderTitle(source) === '',
    ).map(({ label, source }) => `${label}: ${JSON.stringify(source)}`)

    expect(blanked).toEqual([])
  })
})

describe('Markdown inline - block openers in inline mode', () => {
  it.each(TITLE_CASES)(
    'renders the text of a $label source',
    ({ source, expected }) => {
      expect(renderInline(source)).toContain(expected)
    },
  )
})

describe('inline Markdown typography', () => {
  it.each([true, false])(
    'inherits the surrounding type and preserves marks with noLinks=%s',
    (noLinks) => {
      const source = '**Coastal** *weather* [report](https://example.test/)'
      const { body } = render(Markdown, {
        props: { source, inline: true, noLinks },
      })
      const fragment = JSDOM.fragment(body)
      expect(fragment.firstElementChild?.tagName).toBe('SPAN')
      expect(fragment.textContent?.trim()).toBe('Coastal weather report')
      expect(fragment.querySelector('strong')?.textContent).toBe('Coastal')
      expect(fragment.querySelector('em')?.textContent).toBe('weather')
      expect(fragment.querySelectorAll('a')).toHaveLength(noLinks ? 0 : 1)
      expect(fragment.querySelectorAll('p, .content-prose')).toHaveLength(0)
      expect(body).not.toMatch(/leading-|space-y-|max-w|width:/)
    },
  )
})
