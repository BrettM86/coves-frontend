import { describe, expect, it } from 'vitest'
import { XrpcError } from '$lib/api/coves/xrpc'
import { NSID } from '$lib/api/coves/client'
import {
  communityNamePreview,
  createCommunityErrorMessage,
  creationAllowanceNotice,
  firstInvalidCommunityNameChar,
  isCommunityNotFoundError,
  validateCommunityName,
} from './create-community'

describe('validateCommunityName', () => {
  it.each([
    { name: '', expected: 'required' },
    { name: 'a', expected: 'tooShort' },
    { name: 'ab', expected: 'tooShort' },
    { name: 'abc', expected: undefined },
    { name: 'a-b', expected: undefined },
    { name: 'abcdefghijklmnopqrstuvwx', expected: undefined },
    { name: 'abcdefghijklmnopqrstuvwxy', expected: 'tooLong' },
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

describe('firstInvalidCommunityNameChar', () => {
  it.each([
    { name: 'orchids', expected: undefined },
    { name: '-abc', expected: undefined },
    { name: 'my%name', expected: '%' },
    { name: 'a.b', expected: '.' },
    { name: 'foo@bar!', expected: '@' },
  ])('"$name" → $expected', ({ name, expected }) => {
    expect(firstInvalidCommunityNameChar(name)).toBe(expected)
  })
})

describe('isCommunityNotFoundError', () => {
  it.each(['NotFound', 'CommunityNotFound'])(
    'returns true for 404 %s',
    (errorName) => {
      expect(
        isCommunityNotFoundError(
          new XrpcError(
            404,
            errorName,
            'not found',
            undefined,
            NSID.getCommunity,
          ),
        ),
      ).toBe(true)
    },
  )

  it.each([
    {
      case: 'a 500 error',
      error: new XrpcError(500, 'InternalServerError', 'boom'),
    },
    {
      case: 'a 404 with another error name',
      error: new XrpcError(404, 'OtherError', 'nope'),
    },
    { case: 'a non-XRPC error', error: new Error('network down') },
  ])('returns false for $case', ({ error }) => {
    expect(isCommunityNotFoundError(error)).toBe(false)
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
    ).toBe('That name is already taken by a community or a person.')
  })

  it('explains that the viewer has reached their community limit', () => {
    expect(
      createCommunityErrorMessage(
        new XrpcError(
          429,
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

describe('creationAllowanceNotice', () => {
  it.each([
    {
      case: 'remaining below zero',
      allowance: { canCreate: true, limit: 4, remaining: -1 },
    },
    {
      case: 'a fractional remaining',
      allowance: { canCreate: true, limit: 4, remaining: 1.5 },
    },
    {
      case: 'remaining without a limit',
      allowance: { canCreate: false, remaining: 0 },
    },
  ])('shows nothing for $case', ({ allowance }) => {
    expect(creationAllowanceNotice(allowance, false)).toBeUndefined()
  })

  it('reports the limit without a date when nextAvailableAt does not parse', () => {
    expect(
      creationAllowanceNotice(
        {
          canCreate: false,
          limit: 4,
          remaining: 0,
          nextAvailableAt: 'not-a-date',
        },
        false,
      ),
    ).toEqual({ kind: 'reached', limit: 4 })
  })

  it('reports the remaining count from a fresh allowance even after a refusal', () => {
    expect(
      creationAllowanceNotice(
        { canCreate: true, limit: 4, remaining: 2 },
        true,
      ),
    ).toEqual({ kind: 'remaining', remaining: 2 })
  })

  it('reports the limit and date after a refusal when none remain', () => {
    expect(
      creationAllowanceNotice(
        {
          canCreate: true,
          limit: 4,
          remaining: 0,
          nextAvailableAt: '2026-12-13T15:30:00Z',
        },
        true,
      ),
    ).toEqual({
      kind: 'reached',
      limit: 4,
      nextAvailableAt: new Date('2026-12-13T15:30:00Z'),
    })
  })

  it('reports the limit without a number or date after a refusal with no allowance', () => {
    expect(creationAllowanceNotice(undefined, true)).toEqual({
      kind: 'reached',
    })
  })
})
