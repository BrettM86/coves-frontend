import { describe, expect, it } from 'vitest'
import { XrpcError } from '$lib/api/coves'
import { emailVerificationErrorCode } from './errors'

describe('emailVerificationErrorCode', () => {
  it.each([
    {
      status: 429,
      errorName: 'EmailBudgetExhausted',
      expected: 'budgetExhausted',
    },
    { status: 429, errorName: 'RateLimitExceeded', expected: 'rateLimited' },
    { status: 429, errorName: 'UnknownError', expected: 'rateLimited' },
    { status: 400, errorName: 'InvalidEmailCode', expected: 'invalidCode' },
    { status: 400, errorName: 'ExpiredEmailCode', expected: 'expiredCode' },
    { status: 403, errorName: 'AccountNotHosted', expected: 'notHosted' },
    { status: 401, errorName: 'AuthExpired', expected: 'signInAgain' },
    {
      status: 401,
      errorName: 'AuthenticationRequired',
      expected: 'signInAgain',
    },
    { status: 502, errorName: 'UpstreamFailure', expected: 'generic' },
  ])(
    'maps XRPC $status $errorName to $expected',
    ({ status, errorName, expected }) => {
      const error = new XrpcError(status, errorName, 'request failed')

      expect(emailVerificationErrorCode(error)).toBe(expected)
    },
  )

  it.each([
    'constructor',
    'toString',
    '__proto__',
    'hasOwnProperty',
    'valueOf',
  ])(
    'maps a server error named %s to generic, not an Object.prototype member',
    (errorName) => {
      const error = new XrpcError(400, errorName, 'request failed')

      expect(emailVerificationErrorCode(error)).toBe('generic')
    },
  )

  it('maps a network failure to generic', () => {
    expect(emailVerificationErrorCode(new TypeError('fetch failed'))).toBe(
      'generic',
    )
  })
})
