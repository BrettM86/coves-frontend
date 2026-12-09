import { describe, expect, it } from 'vitest'
import type { ProfileInfo } from '$lib/app/state/auth.svelte'
import { needsEmailVerification } from './needs'

const authenticated = (verifiedMethods?: string[]): ProfileInfo =>
  ({
    type: 'authenticated',
    id: 'did:plc:abcdefghijklmnopqrstuvwx',
    instance: 'https://coves.social',
    jwt: 'authenticated',
    did: 'did:plc:abcdefghijklmnopqrstuvwx',
    handle: 'mari.test',
    verifiedMethods,
  }) as ProfileInfo

const guest = {
  type: 'guest',
  id: 'guest',
  instance: 'https://coves.social',
} as ProfileInfo

describe('needsEmailVerification', () => {
  it.each([
    { label: 'nothing verified', profile: authenticated([]), expected: true },
    {
      label: 'another method verified but not email',
      profile: authenticated(['phone']),
      expected: true,
    },
    {
      label: 'email verified',
      profile: authenticated(['email']),
      expected: false,
    },
    {
      label: 'no verifiedMethods (not hosted on the Coves PDS)',
      profile: authenticated(undefined),
      expected: false,
    },
    { label: 'a guest', profile: guest, expected: false },
  ])('is $expected for $label', ({ profile, expected }) => {
    expect(needsEmailVerification(profile)).toBe(expected)
  })
})
