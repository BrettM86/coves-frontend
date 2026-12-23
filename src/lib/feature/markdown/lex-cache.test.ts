import { inspect } from 'node:util'
import { JSDOM } from 'jsdom'
import type { Lexer as LexerType } from 'marked'
import type { ComponentProps } from 'svelte'
import { describe, expect, it, vi } from 'vitest'

vi.mock('$app/environment', () => ({
  browser: true,
  dev: false,
  building: false,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))

const { Lexer } = await import('marked')
const { render } = await import('svelte/server')
const { default: Markdown } = await import('./Markdown.svelte')

/** Every token kind the renderers handle, block and inline. */
const EVERY_TOKEN = [
  '# Heading *em*',
  '',
  'Para **strong** _em_ ~~del~~ `code` ~sub~ ^sup^ [link](https://example.com) ![alt](https://example.com/a.png) https://example.org \\*escaped\\*',
  '',
  '> quote',
  '',
  '- item one',
  '- [ ] task',
  '',
  '1. first',
  '',
  '```js',
  'code()',
  '```',
  '',
  '---',
  '',
  '<b>html</b>',
  '',
  '| h1 | h2 |',
  '| :- | -: |',
  '| a  | b  |',
  '',
  '::: spoiler title',
  'hidden *text*',
  ':::',
].join('\n')

type MarkdownProps = ComponentProps<typeof Markdown>

/** The rendered fragment of `source`, through the public component. */
const rendered = (
  source: string,
  props: Omit<MarkdownProps, 'source'> = {},
): DocumentFragment =>
  JSDOM.fragment(render(Markdown, { props: { ...props, source } }).body)

/** Every marked entry point ends in this method, once per parse. */
const spyOnParser = () => vi.spyOn(Lexer.prototype, 'lex')

describe('Markdown lexing in the browser', () => {
  it('lexes a source once however often it is rendered', () => {
    const parser = spyOnParser()

    const first = rendered('**cached** title')
    const second = rendered('**cached** title')

    expect(first.querySelector('strong')?.textContent).toBe('cached')
    expect(second.querySelector('strong')?.textContent).toBe('cached')
    expect(parser).toHaveBeenCalledTimes(1)
  })

  it('lexes a different source on its own', () => {
    expect(rendered('one *source*').textContent).toContain('one source')
    expect(rendered('another *source*').textContent).toContain('another source')
  })

  it('keeps 500 sources and drops the least recently used one', () => {
    rendered('promoted *source*')
    for (let index = 0; index < 499; index++) rendered(`filler ${index}`)
    const parser = spyOnParser()

    rendered('promoted *source*')
    expect(parser).not.toHaveBeenCalled()

    rendered('one new source')
    parser.mockClear()
    rendered('promoted *source*')
    expect(parser).not.toHaveBeenCalled()
    rendered('filler 0')
    expect(parser).toHaveBeenCalledTimes(1)
  })

  it('still strips javascript: links from a cached source', () => {
    for (const _render of ['lexed', 'cached']) {
      const { body } = render(Markdown, {
        props: { source: '[x](javascript:alert(1))' },
      })
      expect(body).toContain('link removed')
      expect(body).not.toContain('javascript:')
    }
  })

  it('leaves the shared tokens as it found them after rendering', () => {
    // Every instance with the same source renders the one cached token list,
    // so a renderer that changed it would change what every other instance
    // renders.
    const lex = Lexer.prototype.lex
    const parses: { tokens: unknown; before: unknown }[] = []
    spyOnParser().mockImplementation(function (this: LexerType, source) {
      const tokens = lex.call(this, source)
      parses.push({ tokens, before: structuredClone(tokens) })
      return tokens
    })

    const first = render(Markdown, { props: { source: EVERY_TOKEN } }).body
    for (const inline of [false, true])
      for (const noLinks of [false, true])
        rendered(EVERY_TOKEN, { inline, noLinks })
    const again = render(Markdown, { props: { source: EVERY_TOKEN } }).body

    expect(parses).toHaveLength(1)
    expect(parses[0].tokens).toEqual(parses[0].before)
    expect(again).toBe(first)
  })
})

describe('Markdown size gate', () => {
  it.each([2047, 2048])('formats a source of %i UTF-16 units', (length) => {
    const source = '**end**'.padStart(length, 'word ')

    expect(source).toHaveLength(length)
    expect(rendered(source).querySelector('strong')?.textContent).toBe('end')
  })

  it.each([
    { name: '2049 units', source: '**end**'.padStart(2049, 'word ') },
    {
      // 1032 code points, so a gate that counts characters lets it through.
      name: 'astral text over the limit',
      source: `${'😀'.repeat(1025)}**end**`,
    },
    { name: 'benign 10k', source: '**end**'.padStart(10_000, 'word ') },
    {
      name: 'a javascript: link, which preprocessing would rewrite',
      source: '[x](javascript:alert(1))'.padStart(2049, 'word '),
    },
  ])('shows $name as written and never parses it', ({ source }) => {
    const parser = spyOnParser()

    for (const _render of ['first', 'repeat']) {
      const fragment = rendered(source)
      expect(fragment.textContent?.trim()).toBe(source)
      expect(fragment.querySelectorAll('strong, a').length).toBe(0)
    }
    expect(parser).not.toHaveBeenCalled()
  })
})

describe('Markdown parser failure', () => {
  const consoleMethods = ['debug', 'error', 'info', 'log', 'warn'] as const

  it('shows the source, logs none of it, and formats it on the next render', () => {
    const source = '**retry** this comment'
    const logged = consoleMethods.map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    )
    const parser = spyOnParser().mockImplementationOnce(() => {
      throw new Error(`cannot parse ${source}`)
    })

    const failed = rendered(source)
    expect(failed.textContent?.trim()).toBe('**retry** this comment')
    // inspect() also reaches a message or stack nested in a logged object.
    expect(
      inspect(
        logged.map((spy) => spy.mock.calls),
        { depth: null },
      ),
    ).not.toContain('this comment')

    expect(rendered(source).querySelector('strong')?.textContent).toBe('retry')
    rendered(source)
    // The failure, the retry, and nothing for the cached third render.
    expect(parser).toHaveBeenCalledTimes(2)
  })
})
