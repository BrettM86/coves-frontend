import { beforeEach, describe, expect, it, vi } from 'vitest'

const profile = vi.hoisted(() => ({
  isAuthenticated: false,
  sessionExpired: false,
  reopenSessionExpiration: () => {},
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))

const { requireSignIn, signInPrompt } = await import('./sign-in-prompt.svelte')

beforeEach(() => {
  signInPrompt.open = false
})

describe('requireSignIn', () => {
  it.each([
    {
      viewer: 'signed in',
      isAuthenticated: true,
      sessionExpired: false,
      allowed: true,
      promptOpen: false,
    },
    {
      viewer: 'a guest',
      isAuthenticated: false,
      sessionExpired: false,
      allowed: false,
      promptOpen: true,
    },
    {
      // The session recovery banner owns an expired session.
      viewer: 'expired',
      isAuthenticated: false,
      sessionExpired: true,
      allowed: false,
      promptOpen: false,
    },
  ])(
    'returns $allowed and leaves the prompt open=$promptOpen when $viewer',
    ({ isAuthenticated, sessionExpired, allowed, promptOpen }) => {
      profile.isAuthenticated = isAuthenticated
      profile.sessionExpired = sessionExpired

      expect(requireSignIn()).toBe(allowed)
      expect(signInPrompt.open).toBe(promptOpen)
    },
  )
})
