/** The first-sign-in flow stays off the sign-in, sign-up, OAuth and account pages. */
import { describe, expect, it } from 'vitest'
import { shouldRunFirstSignInOnPath } from './route'

describe('shouldRunFirstSignInOnPath', () => {
  it.each([
    ['/login', false],
    ['/signup', false],
    ['/oauth/callback', false],
    ['/accounts', false],
    ['/accounts/login', false],
    ['/', true],
    ['/c/somecommunity', true],
    ['/profile/settings', true],
  ])('%s → %s', (pathname, expected) => {
    expect(shouldRunFirstSignInOnPath(pathname)).toBe(expected)
  })
})
