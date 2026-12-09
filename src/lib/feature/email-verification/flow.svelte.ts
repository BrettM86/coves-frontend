import { XrpcError } from '$lib/api/coves'
import { log } from '$lib/app/util/log'
import { emailVerificationErrorCode } from './errors'
import type { EmailVerificationErrorCode } from './errors'

export interface EmailVerificationDeps {
  request: () => Promise<void>
  confirm: (code: string) => Promise<void>
  onVerified: () => void
}

export type EmailVerificationStep = 'start' | 'code' | 'done'

const CODE_PATTERN = /^\d{6}$/

/** Drives the verify-email dialog: send a code, enter it, confirm. */
export class EmailVerificationFlow {
  step = $state<EmailVerificationStep>('start')
  code = $state('')
  busy = $state(false)
  error = $state<EmailVerificationErrorCode | null>(null)

  #deps: EmailVerificationDeps

  constructor(deps: EmailVerificationDeps) {
    this.#deps = deps
  }

  get #normalizedCode(): string {
    return this.code.replace(/\s/g, '')
  }

  get canConfirm(): boolean {
    return CODE_PATTERN.test(this.#normalizedCode)
  }

  async requestCode(): Promise<void> {
    await this.#run(() => this.#deps.request(), 'code')
  }

  async confirmCode(): Promise<void> {
    if (!this.canConfirm) return
    const code = this.#normalizedCode
    await this.#run(() => this.#deps.confirm(code), 'done')
  }

  /** Sends a new code from the code step, keeping the user on it. */
  async resend(): Promise<void> {
    await this.requestCode()
  }

  async #run(
    send: () => Promise<void>,
    next: EmailVerificationStep,
  ): Promise<void> {
    if (this.busy) return
    this.busy = true
    this.error = null
    try {
      await send()
      this.#advance(next)
    } catch (err) {
      if (err instanceof XrpcError && err.errorName === 'EmailAlreadyVerified')
        this.#advance('done')
      else {
        const code = emailVerificationErrorCode(err)
        // Unexplained failures are logged; never log the typed code.
        if (code === 'generic')
          log.warn(
            '[emailVerification] request failed',
            err,
            err instanceof XrpcError
              ? { status: err.status, errorName: err.errorName }
              : undefined,
          )
        this.error = code
      }
    } finally {
      this.busy = false
    }
  }

  #advance(next: EmailVerificationStep): void {
    this.step = next
    if (next === 'done') this.#deps.onVerified()
  }
}
