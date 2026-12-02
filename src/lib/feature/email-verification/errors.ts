export type EmailVerificationErrorCode =
  | 'budgetExhausted'
  | 'rateLimited'
  | 'invalidCode'
  | 'expiredCode'
  | 'notHosted'
  | 'signInAgain'
  | 'generic'

/** Maps a failed verification request to the error the dialog shows. */
export function emailVerificationErrorCode(
  _err: unknown,
): EmailVerificationErrorCode {
  return 'generic'
}
