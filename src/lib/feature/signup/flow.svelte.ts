export const SIGNUP_TERMS_VERSION = '2026-11-14'
export const PASSWORD_MIN_LENGTH = 8
export const AVAILABILITY_DEBOUNCE_MS = 400

export type SignupCard = 1 | 2 | 3

export type Availability =
  | { state: 'idle' | 'checking' | 'available' | 'taken' | 'unknown' }
  | { state: 'invalid'; message: string }

export type SignupErrorCode =
  | 'handleTaken'
  | 'handleInvalid'
  | 'weakPassword'
  | 'invalidEmail'
  | 'captcha'
  | 'invalidCode'
  | 'expiredCode'
  | 'rateLimited'
  | 'alreadyRegistered'
  | 'setupIncomplete'
  | 'generic'

export interface SignupError {
  card: SignupCard
  code: SignupErrorCode
  message?: string
}

export interface HandleAvailabilityResult {
  available: boolean
  reason?: string
  message?: string
}

export interface SignupDeps {
  fetch: typeof fetch
  checkAvailability: (handle: string) => Promise<HandleAvailabilityResult>
  navigate: (url: string) => void
  handleSuffix: string
  instance: string
  instanceOrigin: string
  redirect: string
  mobileRedirectUri: string | null
}

interface SignupTicket {
  value: string
  verification: 'codeSent' | 'skipped'
}

interface ErrorBody {
  error?: unknown
  message?: unknown
}

/** Parses an error response; a non-JSON body (the plain-text 429) is empty. */
async function readError(response: Response): Promise<ErrorBody> {
  try {
    const body: unknown = await response.json()
    return typeof body === 'object' && body !== null ? body : {}
  } catch {
    return {}
  }
}

function messageOf(body: ErrorBody): string | undefined {
  return typeof body.message === 'string' ? body.message : undefined
}

/**
 * The three-card signup flow: account (handle + password), email with terms
 * and Turnstile, then the emailed code. The account is created only once a
 * ticket is held; a refusal of the handle or password keeps the ticket so
 * fixing card 1 resubmits without a new code.
 */
export class SignupFlow {
  card = $state<SignupCard>(1)
  username = $state('')
  password = $state('')
  email = $state('')
  emailCode = $state('')
  acceptedTerms = $state(false)
  availability = $state<Availability>({ state: 'idle' })
  error = $state<SignupError | null>(null)
  busy = $state(false)

  readonly #deps: SignupDeps
  #ticket: SignupTicket | null = null
  #availabilityTimer: ReturnType<typeof setTimeout> | undefined
  #availabilityRequest = 0

  constructor(deps: SignupDeps) {
    this.#deps = deps
  }

  get handle(): string {
    return this.username.trim().toLowerCase() + this.#deps.handleSuffix
  }

  get canContinueAccount(): boolean {
    const { state } = this.availability
    return (
      this.username.trim() !== '' &&
      state !== 'taken' &&
      state !== 'invalid' &&
      this.password.length >= PASSWORD_MIN_LENGTH
    )
  }

  setUsername(value: string): void {
    this.username = value
    clearTimeout(this.#availabilityTimer)
    const request = ++this.#availabilityRequest
    if (value.trim() === '') {
      this.availability = { state: 'idle' }
      return
    }
    this.availability = { state: 'checking' }
    this.#availabilityTimer = setTimeout(
      () => void this.#checkAvailability(request),
      AVAILABILITY_DEBOUNCE_MS,
    )
  }

  async #checkAvailability(request: number): Promise<void> {
    let availability: Availability
    try {
      const result = await this.#deps.checkAvailability(this.handle)
      if (result.available) availability = { state: 'available' }
      else if (result.reason === 'invalid')
        availability = { state: 'invalid', message: result.message ?? '' }
      else if (result.reason === 'taken') availability = { state: 'taken' }
      else availability = { state: 'unknown' }
    } catch {
      availability = { state: 'unknown' }
    }
    if (request === this.#availabilityRequest) this.availability = availability
  }

  async submitAccount(): Promise<void> {
    if (this.busy || !this.canContinueAccount) return
    if (this.#ticket === null) {
      this.error = null
      this.card = 2
      return
    }
    await this.#run(() => this.#createAccount())
  }

  async requestCode(turnstileToken: string): Promise<void> {
    if (this.busy || !this.acceptedTerms) return
    await this.#run(async () => {
      let response: Response
      try {
        response = await this.#post('/api/signup/email-code', {
          email: this.email,
          turnstileToken,
        })
      } catch {
        this.#fail(this.card, 'generic')
        return false
      }
      if (!response.ok) {
        const body = await readError(response)
        if (response.status === 429) this.#fail(this.card, 'rateLimited')
        else if (body.error === 'InvalidEmail') this.#fail(2, 'invalidEmail')
        else if (body.error === 'InvalidCaptcha') this.#fail(2, 'captcha')
        else this.#fail(this.card, 'generic')
        return false
      }
      const body: { signupTicket?: unknown; verification?: unknown } =
        await response.json().catch(() => ({}))
      if (
        typeof body.signupTicket !== 'string' ||
        (body.verification !== 'codeSent' && body.verification !== 'skipped')
      ) {
        this.#fail(this.card, 'generic')
        return false
      }
      this.#ticket = {
        value: body.signupTicket,
        verification: body.verification,
      }
      this.emailCode = ''
      this.error = null
      if (body.verification === 'skipped') return this.#createAccount()
      this.card = 3
      return false
    })
  }

  async submitCode(): Promise<void> {
    if (this.busy || this.#ticket?.verification !== 'codeSent') return
    await this.#run(() => this.#createAccount())
  }

  /** Stops a pending availability check; call when the page goes away. */
  dispose(): void {
    clearTimeout(this.#availabilityTimer)
    this.#availabilityRequest++
  }

  changeEmail(): void {
    this.#ticket = null
    this.emailCode = ''
    this.error = null
    this.card = 2
  }

  /** Runs a step with busy set; busy stays set once the page navigates away. */
  async #run(step: () => Promise<boolean>): Promise<void> {
    this.busy = true
    let navigated = false
    try {
      navigated = await step()
    } finally {
      if (!navigated) this.busy = false
    }
  }

  #post(url: string, body: unknown): Promise<Response> {
    return this.#deps.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  #fail(card: SignupCard, code: SignupErrorCode, message?: string): void {
    this.card = card
    this.error =
      message === undefined ? { card, code } : { card, code, message }
  }

  /** Creates the account with the held ticket; true once navigating away. */
  async #createAccount(): Promise<boolean> {
    const ticket = this.#ticket
    if (ticket === null) return false
    const handle = this.handle
    let response: Response
    try {
      response = await this.#post('/api/signup/account', {
        handle,
        email: this.email,
        password: this.password,
        acceptedTermsVersion: SIGNUP_TERMS_VERSION,
        signupTicket: ticket.value,
        ...(ticket.verification === 'codeSent'
          ? { emailCode: this.emailCode }
          : {}),
      })
    } catch {
      this.#fail(this.card, 'generic')
      return false
    }
    if (!response.ok) {
      this.#routeAccountError(
        response.status,
        await readError(response),
        ticket,
      )
      return false
    }
    this.error = null
    return this.#signIn(handle)
  }

  #routeAccountError(
    status: number,
    body: ErrorBody,
    ticket: SignupTicket,
  ): void {
    if (status === 429) return this.#fail(this.card, 'rateLimited')
    switch (body.error) {
      case 'HandleNotAvailable':
        return this.#fail(1, 'handleTaken')
      case 'InvalidHandle':
        return this.#fail(1, 'handleInvalid', messageOf(body))
      case 'WeakPassword':
        return this.#fail(1, 'weakPassword', messageOf(body))
      case 'InvalidEmail':
        return this.#fail(2, 'invalidEmail')
      case 'InvalidEmailCode':
        return this.#fail(3, 'invalidCode')
      case 'ExpiredSignupTicket':
      case 'InvalidSignupTicket':
        if (ticket.verification === 'codeSent')
          return this.#fail(3, 'expiredCode')
        this.#ticket = null
        return this.#fail(2, 'expiredCode')
      case 'EmailAlreadyRegistered':
        return this.#fail(this.card, 'alreadyRegistered')
      case 'AccountSetupIncomplete':
        return this.#fail(this.card, 'setupIncomplete')
      default:
        return this.#fail(this.card, 'generic')
    }
  }

  /** Starts OAuth for the new account; true once navigating away. */
  async #signIn(handle: string): Promise<boolean> {
    const { mobileRedirectUri, instanceOrigin, instance, redirect } = this.#deps
    if (mobileRedirectUri !== null) {
      this.#deps.navigate(
        `${instanceOrigin}/oauth/mobile/login?handle=${encodeURIComponent(handle)}&redirect_uri=${encodeURIComponent(mobileRedirectUri)}`,
      )
      return true
    }
    try {
      const response = await this.#post('/api/auth/login', {
        handle,
        instance,
        redirect,
      })
      const body: { redirectUrl?: unknown } = response.ok
        ? await response.json()
        : {}
      if (typeof body.redirectUrl === 'string') {
        this.#deps.navigate(body.redirectUrl)
        return true
      }
    } catch {
      // Falls through: the account exists but sign-in could not start.
    }
    this.#fail(this.card, 'setupIncomplete')
    return false
  }
}
