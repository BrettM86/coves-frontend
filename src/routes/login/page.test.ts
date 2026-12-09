/**
 * Server render of the sign-in page. Password reset belongs to the PDS
 * sign-in page; this page only points the user there.
 */
import { JSDOM } from 'jsdom'
import { render } from 'svelte/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.stubGlobal('__VERSION__', 'test')

import LoginPage from './+page.svelte'

function renderPage(): Document {
  const { body } = render(LoginPage, {
    context: new Map([
      [
        '__request__',
        {
          page: {
            url: new URL('/login', 'http://localhost'),
            route: { id: '/login' },
            state: {},
          },
        },
      ],
    ]),
  })
  return new JSDOM(body).window.document
}

describe('login page', () => {
  it('shows the forgot-password help line', () => {
    const doc = renderPage()
    expect(
      doc.querySelector('#handle'),
      'precondition: form rendered',
    ).not.toBeNull()
    const help = doc.querySelector('[data-testid="login-forgot-password"]')
    expect(help).not.toBeNull()
    expect(help?.textContent?.trim()).not.toBe('')
  })
})
