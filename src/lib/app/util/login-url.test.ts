import { describe, expect, it } from 'vitest'
import { authReturnTarget, loginUrl } from './login-url'

describe('loginUrl', () => {
  it.each([
    '/',
    '/explore/communities?sort=new#latest',
    '/c/orchids?tag=a%26b&sort=top#reply-2',
    '/profile/alice.example.invalid?tab=comments#recent',
  ])('returns to the exact current page %s', (path) => {
    const result = new URL(
      loginUrl(new URL(path, 'https://web.example.invalid')),
      'https://web.example.invalid',
    )
    expect(result.pathname).toBe('/login')
    expect(result.searchParams.get('redirect')).toBe(path)
    expect(result.hash).toBe('')
  })

  it('keeps the original destination when already on the login page', () => {
    const current = new URL(
      '/login?' +
        new URLSearchParams({
          redirect: '/c/orchids?sort=top#reply',
          error: 'access_denied',
        }),
      'https://web.example.invalid',
    )
    const result = new URL(loginUrl(current), current.origin)
    expect(result.pathname).toBe('/login')
    expect(result.searchParams.get('redirect')).toBe(
      '/c/orchids?sort=top#reply',
    )
  })

  it('does not create a login-to-login loop without a saved destination', () => {
    const current = new URL('https://web.example.invalid/login')
    const result = new URL(loginUrl(current), current.origin)
    expect(result.pathname).toBe('/login')
    expect(result.searchParams.get('redirect') ?? '/').toBe('/')
  })
})

describe('authReturnTarget', () => {
  it.each([
    [null, '/'],
    ['/profile/alice?tab=posts#p1', '/profile/alice?tab=posts#p1'],
    ['/login?redirect=%2Fc%2Fgardening', '/c/gardening'],
    [
      '/login?redirect=%2Fsignup%3Fredirect%3D%252Flogin%253Fredirect%253D%25252Fc%25252Fgardening',
      '/c/gardening',
    ],
    ['/signup', '/'],
    ['/login/?redirect=%2Fc%2Fgardening', '/c/gardening'],
    ['/signup/?redirect=%2Fc%2Fgardening', '/c/gardening'],
    ['https://evil.example.invalid/c/gardening', '/'],
    ['//evil.example.invalid/c/gardening', '/'],
    ['/\\evil.example.invalid', '/'],
    ['c/gardening', '/'],
    ['/login?redirect=%2F%2Fevil.example.invalid', '/'],
    ['/login?redirect=https%3A%2F%2Fevil.example.invalid', '/'],
    ['/login?redirect=%2F%5Cevil.example.invalid', '/'],
  ])('%s → %s', (destination, expected) => {
    expect(authReturnTarget(destination)).toBe(expected)
  })
})

describe('authReturnTarget with malformed input', () => {
  it.each([
    '//[',
    '/login?redirect=//[',
    'http://[',
    '/login?redirect=%E0%A4%A',
  ])('returns home instead of throwing for %s', (destination) => {
    expect(() => authReturnTarget(destination)).not.toThrow()
    expect(authReturnTarget(destination)).toBe('/')
  })
})
