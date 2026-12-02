import type { EmailVerificationErrorCode } from './errors'

export interface EmailVerificationDeps {
  request: () => Promise<void>
  confirm: (code: string) => Promise<void>
  onVerified: () => void
}

export type EmailVerificationStep = 'start' | 'code' | 'done'

/** Drives the verify-email dialog: send a code, enter it, confirm. */
export class EmailVerificationFlow {
  step = $state<EmailVerificationStep>('start')
  code = $state('')
  busy = $state(false)
  error = $state<EmailVerificationErrorCode | null>(null)

  constructor(_deps: EmailVerificationDeps) {}

  get canConfirm(): boolean {
    return false
  }

  async requestCode(): Promise<void> {}

  async confirmCode(): Promise<void> {}

  async resend(): Promise<void> {}
}
