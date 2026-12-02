import { describe, expect, it } from 'vitest'
import { XrpcError } from '$lib/api/coves/xrpc'
import { NSID } from '$lib/api/coves/client'
import {
  communityNamePreview,
  createCommunityErrorMessage,
  validateCommunityName,
} from './create-community'

describe('validateCommunityName', () => {
  it.each([
    { name: '', expected: 'required' },
    { name: 'a', expected: undefined },
    { name: 'a-b', expected: undefined },
    { name: 'abcdefghijklmnop', expected: undefined },
    { name: 'abcdefghijklmnopq', expected: 'tooLong' },
    { name: 'a.b', expected: 'invalidCharacters' },
    { name: '-abc', expected: 'invalidCharacters' },
    { name: 'abc-', expected: 'invalidCharacters' },
    { name: 'c-gaming', expected: 'reservedPrefix' },
    { name: 'cgaming', expected: undefined },
    { name: 'ac-b', expected: undefined },
  ])('"$name" → $expected', ({ name, expected }) => {
    expect(validateCommunityName(name)).toBe(expected)
  })
})

describe('createCommunityErrorMessage', () => {
  it('explains that community creation is restricted', () => {
    expect(
      createCommunityErrorMessage(
        new XrpcError(
          403,
          'CommunityCreationRestricted',
          'community creation is restricted',
          undefined,
          NSID.createCommunity,
        ),
      ),
    ).toBe('Community creation is limited to instance admins right now.')
  })

  it('explains that the name is taken', () => {
    expect(
      createCommunityErrorMessage(
        new XrpcError(
          409,
          'NameTaken',
          'name taken',
          undefined,
          NSID.createCommunity,
        ),
      ),
    ).toBe('That name is already taken.')
  })

  it('explains that the viewer has reached their community limit', () => {
    expect(
      createCommunityErrorMessage(
        new XrpcError(
          400,
          'TooManyCommunities',
          'too many communities',
          undefined,
          NSID.createCommunity,
        ),
      ),
    ).toBe("You've reached the limit on communities you can create.")
  })

  it('falls back to the general error message for other failures', () => {
    expect(
      createCommunityErrorMessage(
        new XrpcError(500, 'InternalServerError', 'boom'),
      ),
    ).toBe('The server couldn’t complete your request. Please try again.')
  })
})

describe('communityNamePreview', () => {
  it.each([
    {
      name: 'orchids',
      domain: 'coves.social',
      expected: '!orchids@coves.social',
    },
    { name: 'orchids', domain: null, expected: undefined },
    { name: '', domain: 'coves.social', expected: undefined },
  ])('("$name", $domain) → $expected', ({ name, domain, expected }) => {
    expect(communityNamePreview(name, domain)).toBe(expected)
  })
})
