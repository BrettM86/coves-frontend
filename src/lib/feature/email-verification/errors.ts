import { XrpcError } from '$lib/api/coves'

export type EmailVerificationErrorCode =
  | 'budgetExhausted'
  | 'rateLimited'
  | 'invalidCode'
  | 'expiredCode'
  | 'notHosted'
  | 'signInAgain'
  | 'generic'

const BY_ERROR_NAME: Record<string, EmailVerificationErrorCode> = {
  EmailBudgetExhausted: 'budgetExhausted',
  RateLimitExceeded: 'rateLimited',
  InvalidEmailCode: 'invalidCode',
  ExpiredEmailCode: 'expiredCode',
  AccountNotHosted: 'notHosted',
}

/** Maps a failed verification request to the error the dialog shows. */
export function emailVerificationErrorCode(
  err: unknown,
): EmailVerificationErrorCode {
  if (!(err instanceof XrpcError)) return 'generic'
  if (Object.hasOwn(BY_ERROR_NAME, err.errorName))
    return BY_ERROR_NAME[err.errorName]
  if (err.status === 401) return 'signInAgain'
  // The rate limiter can answer 429 without an XRPC error body.
  if (err.status === 429) return 'rateLimited'
  return 'generic'
}
