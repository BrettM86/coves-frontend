import { JSDOM } from 'jsdom'
import { render } from 'svelte/server'
import { describe, expect, it } from 'vitest'
import guidelinesSource from '$lib/assets/community-guidelines.md?raw'
import Guidelines from './+page.svelte'

/**
 * The text a reader sees for `source`, worked out without the app's Markdown
 * code: only the syntax the guidelines use is removed. Whitespace goes too,
 * since blocks carry none between them in `textContent`.
 */
const publishedText = (source: string) =>
  source
    .replace(/^---$/gm, '')
    .replace(/^(?:#{1,6}|-|\d+\.) /gm, '')
    .replace(/\*\*/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, '')

describe('public community guidelines', () => {
  const page = JSDOM.fragment(render(Guidelines).body)

  it('publishes the complete guidelines at their dedicated route', () => {
    const text = page.textContent?.replace(/\s+/g, '')

    expect(text).toContain('Heythere!WelcometoCoves.')
    expect(text).toBe(publishedText(guidelinesSource))
  })

  it('formats them, although they are longer than user text may be', () => {
    expect(page.querySelector('h1')?.textContent?.trim()).toBe(
      'Community Guidelines',
    )
    expect(
      page
        .querySelector('a[href="https://coves.social/safety/child-safety"]')
        ?.textContent?.trim(),
    ).toBe('Child Safety Policy')
  })
})
