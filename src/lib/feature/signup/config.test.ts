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
  ])('%s wins in dev and production', (_name, env, expected) => {
    expect([
      signupHandleSuffix(env, true),
      signupHandleSuffix(env, false),
    ]).toEqual([expected, expected])
  })

  it.each([
    ['unset', {}],
    ['empty', { PUBLIC_HANDLE_SUFFIX: '' }],
    ['blank', { PUBLIC_HANDLE_SUFFIX: '   ' }],
  ])(
    '%s falls back to the local PDS domain in dev and .coves.social in production',
    (_name, env) => {
      expect([
        signupHandleSuffix(env, true),
        signupHandleSuffix(env, false),
      ]).toEqual(['.local.coves.dev', '.coves.social'])
    },
  )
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
