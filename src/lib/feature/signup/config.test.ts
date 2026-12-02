import { describe, expect, it } from 'vitest'
import { signupHandleSuffix, turnstileSiteKey } from './config'

describe('signupHandleSuffix', () => {
  it.each([
    [
      'a configured suffix with its leading dot',
      { PUBLIC_HANDLE_SUFFIX: '.local.coves.dev' },
      '.local.coves.dev',
    ],
    [
      'a configured suffix missing the leading dot',
      { PUBLIC_HANDLE_SUFFIX: 'example.test' },
      '.example.test',
    ],
    ['unset', {}, '.coves.social'],
    ['empty', { PUBLIC_HANDLE_SUFFIX: '' }, '.coves.social'],
    ['blank', { PUBLIC_HANDLE_SUFFIX: '   ' }, '.coves.social'],
  ])('%s', (_name, env, expected) => {
    expect(signupHandleSuffix(env)).toBe(expected)
  })
})

describe('turnstileSiteKey', () => {
  it.each([
    [
      'configured key in dev',
      { PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAAAAsite' },
      true,
      '0x4AAAAAAAsite',
    ],
    [
      'configured key in production',
      { PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAAAAsite' },
      false,
      '0x4AAAAAAAsite',
    ],
    [
      'unset key in dev uses the Cloudflare test key',
      {},
      true,
      '1x00000000000000000000AA',
    ],
  ])('%s', (_name, env, dev, expected) => {
    expect(turnstileSiteKey(env, dev)).toBe(expected)
  })

  it('unset key in production is empty, while a configured one is kept', () => {
    expect([
      turnstileSiteKey({}, false),
      turnstileSiteKey({ PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAAAAsite' }, false),
    ]).toEqual(['', '0x4AAAAAAAsite'])
  })
})
