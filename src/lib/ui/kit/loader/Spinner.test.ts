import { describe, expect, it } from 'vitest'
import { render } from 'svelte/server'
import { JSDOM } from 'jsdom'
import Spinner from './Spinner.svelte'

// Accessible name of a status region: aria-labelledby, then aria-label, then
// an SVG <title> child, per the accname rules that apply to these elements.
function accessibleName(element: Element): string {
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy) {
    return labelledBy
      .split(/\s+/)
      .map((id) => element.ownerDocument.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim()
  }
  const label = element.getAttribute('aria-label')
  if (label) return label.trim()
  const title = Array.from(element.children).find(
    (child) => child.tagName.toLowerCase() === 'title',
  )
  return title?.textContent?.trim() ?? ''
}

describe('Spinner accessibility', () => {
  it.each([
    {
      case: 'labelled',
      props: { label: 'Loading comments' },
      expectedStatusNames: ['Loading comments'],
      // The labelled spinner may name the svg itself or a wrapper, so the
      // svg's aria-hidden is not part of this row's contract.
      expectedSvgAriaHidden: undefined,
    },
    {
      case: 'unlabelled',
      props: {},
      expectedStatusNames: [],
      expectedSvgAriaHidden: 'true',
    },
  ])(
    '$case spinner exposes the expected status role and name',
    ({ props, expectedStatusNames, expectedSvgAriaHidden }) => {
      const { body } = render(Spinner, { props })
      const { document } = new JSDOM(`<body>${body}</body>`).window

      const statuses = Array.from(document.querySelectorAll('[role="status"]'))
      expect(statuses.map(accessibleName)).toEqual(expectedStatusNames)
      // A status inside an aria-hidden subtree is not exposed at all.
      for (const status of statuses) {
        expect(status.closest('[aria-hidden="true"]')).toBeNull()
      }

      const svg = document.querySelector('svg')
      expect(svg).not.toBeNull()
      if (expectedSvgAriaHidden !== undefined) {
        expect(svg?.getAttribute('aria-hidden')).toBe(expectedSvgAriaHidden)
      }
    },
  )
})
