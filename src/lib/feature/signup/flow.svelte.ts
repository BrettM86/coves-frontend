import type { HandleAvailability } from '$lib/api/coves/types'

export const SIGNUP_TERMS_VERSION = '2026-11-14'
export const PASSWORD_MIN_LENGTH = 8
/** How long Resend stays off after a code is sent. */
export const RESEND_COOLDOWN_MS = 60_000
/** The PDS's limit on the name in front of the domain. */
export const USERNAME_MAX_LENGTH = 24
export const AVAILABILITY_DEBOUNCE_MS = 400

export type SignupCard = 1 | 2 | 3

export type Availability =
  | { state: 'idle' | 'checking' | 'available' | 'taken' | 'unknown' }
  | { state: 'invalid'; message: string }
  | { state: 'invalidCharacters'; characters: string }
  | { state: 'tooLong' }
  | { state: 'reserved' }

export type SignupErrorCode =
  | 'handleTaken'
  | 'handleInvalid'
  | 'weakPassword'
  | 'invalidEmail'
  | 'captcha'
  | 'invalidCode'
  | 'expiredCode'
  | 'expiredTicket'
  | 'rateLimited'
  | 'alreadyRegistered'
  | 'setupIncomplete'
  | 'generic'

export interface SignupError {
  resend?: true
  card: SignupCard
  code: SignupErrorCode
  message?: string
}

export type HandleAvailabilityResult = HandleAvailability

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
  /** The address the ticket was issued for; createAccount sends this one. */
  email: string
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
 * fixing card 1 resubmits without a new code. A ticket that can never succeed
 * again (expired, invalid, spent or refused email) is dropped. Once the
 * account exists the flow is finished and every submit does nothing.
 */
export class SignupFlow {
  card = $state<SignupCard>(1)
  username = $state('')
  password = $state('')
  email = $state('')
  emailCode = $state('')
  availability = $state<Availability>({ state: 'idle' })
  /** When the last code was sent, for the Resend cooldown. */
  codeSentAt = $state<number | null>(null)
  error = $state<SignupError | null>(null)
  busy = $state(false)

  readonly #deps: SignupDeps
  #ticket = $state<SignupTicket | null>(null)
  #finished = $state(false)
  #codeSentTo = $state<string | null>(null)
  /** The handle the account was created with, once it exists. */
  #createdHandle: string | null = null
  #disposed = false
  #availabilityTimer: ReturnType<typeof setTimeout> | undefined
  #availabilityRequest = 0

  constructor(deps: SignupDeps) {
    this.#deps = deps
  }

  get handleSuffix(): string {
    return this.#deps.handleSuffix
  }

  get handle(): string {
    return this.username.trim().toLowerCase() + this.#deps.handleSuffix
  }

  /** True once the account exists; nothing more is submitted. */
  get finished(): boolean {
    return this.#finished
  }

  /** Whether card 3 can submit: a code was sent and nothing is pending. */
  get canSubmitCode(): boolean {
    return (
      this.#ticket?.verification === 'codeSent' && !this.#finished && !this.busy
    )
  }

  /**
   * The address the last code was sent to, which is the one createAccount
   * sends; kept after the ticket is spent so card 3 still names it.
   */
  get codeSentTo(): string | null {
    return this.#codeSentTo
  }

  /**
   * Where the "Log in" link goes after the account exists without a session:
   * the mobile OAuth start for the created handle in mobile mode, null on web.
   */
  get signInUrl(): string | null {
    const { mobileRedirectUri } = this.#deps
    if (mobileRedirectUri === null || this.#createdHandle === null) return null
    return this.#mobileSignInUrl(this.#createdHandle, mobileRedirectUri)
  }

  get canContinueAccount(): boolean {
    const { state } = this.availability
    return (
      this.username.trim() !== '' &&
      state !== 'taken' &&
      state !== 'invalid' &&
      state !== 'invalidCharacters' &&
      state !== 'tooLong' &&
      state !== 'reserved' &&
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
    const characters = disallowedHandleCharacters(value)
    if (characters !== '') {
      this.availability = { state: 'invalidCharacters', characters }
      return
    }
    if (value.trim().length > USERNAME_MAX_LENGTH) {
      this.availability = { state: 'tooLong' }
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
      // The server words a reserved name only in its message.
      else if (
        result.reason === 'invalid' &&
        /reserved/i.test(result.message ?? '')
      )
        availability = { state: 'reserved' }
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
    if (this.busy || this.#finished || !this.canContinueAccount) return
    if (this.#ticket === null) {
      this.error = null
      this.card = 2
      return
    }
    await this.#run(() => this.#createAccount())
  }

  backToAccount(): void {
    if (this.card !== 2 || this.busy || this.#finished) return
    this.#ticket = null
    this.error = null
    this.card = 1
  }

  async requestCode(turnstileToken: string): Promise<void> {
    if (this.busy || this.#finished) return
    await this.#run(async () => {
      // A resend from card 3 goes to the address the code was sent to, not
      // an edit made to the email field while the first request was pending.
      const email =
        this.card === 3 && this.#codeSentTo !== null
          ? this.#codeSentTo
          : this.email
      // Cleared as the request starts, so a code typed while it is pending
      // (the new email can land first) survives the reply.
      this.emailCode = ''
      const fail = (code: SignupErrorCode) => {
        this.error = {
          card: this.card,
          code,
          ...(this.card === 3 && { resend: true }),
        }
      }
      let response: Response
      try {
        response = await this.#post('/api/signup/email-code', {
          email,
          turnstileToken,
        })
      } catch {
        if (this.#disposed) return true
        fail('generic')
        return false
      }
      if (this.#disposed) return true
      if (!response.ok) {
        const body = await readError(response)
        if (response.status === 429) fail('rateLimited')
        else if (body.error === 'InvalidEmail') this.#fail(2, 'invalidEmail')
        else if (body.error === 'InvalidCaptcha')
          // A failed resend keeps card 3: the code already sent still works.
          fail('captcha')
        else fail('generic')
        return false
      }
      const body: { signupTicket?: unknown; verification?: unknown } =
        await response.json().catch(() => ({}))
      if (this.#disposed) return true
      if (
        typeof body.signupTicket !== 'string' ||
        (body.verification !== 'codeSent' && body.verification !== 'skipped')
      ) {
        fail('generic')
        return false
      }
      this.#ticket = {
        value: body.signupTicket,
        verification: body.verification,
        email,
      }
      this.#codeSentTo = body.verification === 'codeSent' ? email : null
      this.codeSentAt = body.verification === 'codeSent' ? Date.now() : null
      this.error = null
      if (body.verification === 'skipped') return this.#createAccount()
      this.card = 3
      return false
    })
  }

  async submitCode(): Promise<void> {
    if (!this.canSubmitCode) return
    await this.#run(() => this.#createAccount())
  }

  /**
   * Stops a pending availability check and any continuation of a pending
   * request; call when the page goes away.
   */
  dispose(): void {
    this.#disposed = true
    clearTimeout(this.#availabilityTimer)
    this.#availabilityRequest++
  }

  changeEmail(): void {
    if (this.#finished) return
    this.#ticket = null
    this.#codeSentTo = null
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
        email: ticket.email,
        password: this.password,
        acceptedTermsVersion: SIGNUP_TERMS_VERSION,
        signupTicket: ticket.value,
        ...(ticket.verification === 'codeSent'
          ? { emailCode: this.emailCode }
          : {}),
      })
    } catch {
      if (this.#disposed) return true
      this.#fail(this.card, 'generic')
      return false
    }
    if (this.#disposed) return true
    if (!response.ok) {
      const body = await readError(response)
      if (body.error === 'AccountSetupIncomplete') this.#finish(handle)
      this.#routeAccountError(response.status, body, ticket)
      return false
    }
    this.#finish(handle)
    this.error = null
    return this.#signIn(handle)
  }

  /** The account exists: the ticket is spent and nothing more is sent. */
  #finish(handle: string): void {
    this.#finished = true
    this.#createdHandle = handle
    this.#ticket = null
  }

  #routeAccountError(
    status: number,
    body: ErrorBody,
    ticket: SignupTicket,
  ): void {
    if (status === 429) return this.#fail(this.card, 'rateLimited')
    switch (body.error) {
      case 'HandleNotAvailable':
        this.availability = { state: 'taken' }
        return this.#fail(1, 'handleTaken')
      case 'InvalidHandle':
        return this.#fail(1, 'handleInvalid', messageOf(body))
      case 'WeakPassword':
        return this.#fail(1, 'weakPassword', messageOf(body))
      case 'InvalidEmail':
        this.#ticket = null
        return this.#fail(2, 'invalidEmail')
      case 'InvalidEmailCode':
        return this.#fail(3, 'invalidCode')
      case 'ExpiredSignupTicket':
      case 'InvalidSignupTicket':
        // Retrying can never succeed: a new code or a new check is needed.
        this.#ticket = null
        if (ticket.verification === 'codeSent')
          return this.#fail(3, 'expiredCode')
        return this.#fail(2, 'expiredTicket')
      case 'EmailAlreadyRegistered':
        this.#ticket = null
        return this.#fail(this.card, 'alreadyRegistered')
      case 'AccountSetupIncomplete':
        return this.#fail(this.card, 'setupIncomplete')
      default:
        return this.#fail(this.card, 'generic')
    }
  }

  /** Starts OAuth for the new account; true once navigating away. */
  async #signIn(handle: string): Promise<boolean> {
    const { mobileRedirectUri, instance, redirect } = this.#deps
    if (mobileRedirectUri !== null) {
      this.#deps.navigate(this.#mobileSignInUrl(handle, mobileRedirectUri))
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
      if (this.#disposed) return true
      if (typeof body.redirectUrl === 'string') {
        this.#deps.navigate(body.redirectUrl)
        return true
      }
    } catch {
      // Falls through: the account exists but sign-in could not start.
    }
    if (this.#disposed) return true
    this.#fail(this.card, 'setupIncomplete')
    return false
  }

  #mobileSignInUrl(handle: string, mobileRedirectUri: string): string {
    return `${this.#deps.instanceOrigin}/oauth/mobile/login?handle=${encodeURIComponent(handle)}&redirect_uri=${encodeURIComponent(mobileRedirectUri)}`
  }
}

/**
 * The characters a username may not hold, each listed once in typing order.
 * A username is one handle label: letters, digits and hyphens. Case is
 * folded before the check, as `handle` lowercases it.
 */
export function disallowedHandleCharacters(username: string): string {
  const found: string[] = []
  for (const character of username.trim().toLowerCase()) {
    if (!/[a-z0-9-]/.test(character) && !found.includes(character))
      found.push(character)
  }
  return found
    .map((character) => (character === ' ' ? 'spaces' : `“${character}”`))
    .join(', ')
}

// The HTML standard's rule for a valid email address (what type="email"
// checks), plus a dot in the domain, since a sign-up address must be on the
// public internet. The server still has the final say.
const EMAIL_PATTERN =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/

export function looksLikeEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim())
}

/** Whole seconds until Resend is allowed again; 0 when it is allowed now. */
export function resendWaitSeconds(
  codeSentAt: number | null,
  now: number,
): number {
  if (codeSentAt === null) return 0
  return Math.max(0, Math.ceil((codeSentAt + RESEND_COOLDOWN_MS - now) / 1000))
}
