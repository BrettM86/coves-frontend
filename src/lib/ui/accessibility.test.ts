import { JSDOM } from 'jsdom'
import { render } from 'svelte/server'
import { expect, it, vi } from 'vitest'
import SegmentedControl from './form/SegmentedControl.svelte'
import ErrorContainer from './info/ErrorContainer.svelte'
import TextArea from './kit/forms/TextArea.svelte'
import TextInput from './kit/forms/TextInput.svelte'
import SidebarButton from './sidebar/SidebarButton.svelte'

const url = vi.hoisted(() => new URL('https://example.test/settings'))
vi.mock('$app/state', () => ({ page: { url } }))

it.each([
  ['/settings', '/settings', 'page'],
  ['/settings/app', '/settings', 'page'],
  ['/settings', '/profile', null],
  ['/login', '/login?redirect=%2F', 'page'],
  ['/signup', '/signup?redirect=%2Fc%2Ftest', 'page'],
  ['/login-extra', '/login', null],
] as const)(
  'on %s indicates whether %s is the current sidebar page',
  (path, href, current) => {
    url.pathname = path
    const { body } = render(SidebarButton, { props: { href, label: 'Page' } })
    const link = JSDOM.fragment(body).querySelector('a')
    expect(link?.getAttribute('aria-current')).toBe(current)
  },
)

it('announces a visible error message as an alert', () => {
  const message = 'Could not save changes'
  const { body } = render(ErrorContainer, { props: { message } })
  expect(
    JSDOM.fragment(body).querySelector('[role="alert"]')?.textContent,
  ).toContain(message)
})

it.each(['input', 'textarea'])(
  'keeps an untouched required %s visually neutral',
  (tag) => {
    const props = { label: 'Name', required: true, value: '' }
    const { body } =
      tag === 'input'
        ? render(TextInput, { props })
        : render(TextArea, { props })
    const field = JSDOM.fragment(body).querySelector(tag)
    expect(field?.matches(':required:invalid')).toBe(true)
    expect(field?.className).not.toMatch(/(?:^|\s)invalid:(?:text|border)-/)
  },
)

it('keeps enabled segments keyboard accessible and disables unavailable radios', () => {
  const { body } = render(SegmentedControl, {
    props: {
      options: ['Left', 'Right'],
      selected: 'Left',
      disabled: [false, true],
    },
  })
  const radios = JSDOM.fragment(body).querySelectorAll<HTMLInputElement>(
    'input[type="radio"]',
  )
  expect(radios).toHaveLength(2)
  expect(radios[0].disabled).toBe(false)
  expect.soft(radios[0].classList.contains('hidden')).toBe(false)
  expect(radios[1].disabled).toBe(true)
})
