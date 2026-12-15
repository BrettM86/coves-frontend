import { JSDOM } from 'jsdom'
import { render } from 'svelte/server'
import { describe, expect, it } from 'vitest'
import RichText from '$lib/feature/richtext/RichText.svelte'
import { facetOver } from '$lib/feature/richtext/test-helpers'
import Markdown from './Markdown.svelte'

const content = 'Forecast\n\nSunny'
const facets = [
  facetOver(content, 'Forecast', {
    $type: 'social.coves.richtext.facet#heading',
    level: 2,
  }),
]

it('renders a blank Markdown line as a separator without an empty paragraph', () => {
  const { body } = render(Markdown, { props: { source: content } })
  const paragraphs = JSDOM.fragment(body).querySelectorAll('article > p')
  expect([...paragraphs].map((paragraph) => paragraph.textContent)).toEqual([
    'Forecast',
    'Sunny',
  ])
})

describe.each(['Markdown', 'RichText'])('%s block typography', (format) => {
  it.each([false, true])(
    'leaves heading styles to shared prose CSS with noStyle=%s',
    (noStyle) => {
      const props = { noStyle, class: 'reader' }
      const { body } =
        format === 'Markdown'
          ? render(Markdown, { props: { ...props, source: '## ' + content } })
          : render(RichText, { props: { ...props, content, facets } })
      const root = JSDOM.fragment(body).querySelector('article.reader')
      const heading = root?.querySelector('h2')
      expect(heading?.textContent?.trim()).toBe('Forecast')
      expect(heading?.className).not.toMatch(/text-|font-|tracking-/)
      expect(root?.textContent).toContain('Sunny')
      expect(root?.classList.contains('content-prose')).toBe(!noStyle)
      expect(root?.className).not.toMatch(/leading-|space-y-/)
    },
  )
})
